import { randomUUID } from 'node:crypto';
import type { Clock, Logger, UnitOfWork } from '../../application/ports.ts';
import { logContext } from '../logging/log_context.ts';
import type { EventBus } from './event_bus.ts';
import type { OutboxMessage, OutboxStore } from './outbox.ts';

export type OutboxRelayOptions = {
    outbox: OutboxStore;
    bus: EventBus;
    uow: UnitOfWork;
    clock: Clock;
    logger: Logger;
    /** A message is given up on after this many failed deliveries. */
    maxAttempts?: number;
    /** The pause before the next delivery grows with every failure: attempt * retryDelaySec. */
    retryDelaySec?: number;
    /** A delivered message is deleted this long after it was processed. */
    retentionHour?: number;
    /** A message that has waited longer than this is worth a warning. */
    lagAlertSec?: number;
};

const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_RETRY_DELAY_SEC = 30;
const DEFAULT_RETENTION_HOUR = 7 * 24;
const DEFAULT_LAG_ALERT_SEC = 300;
/** Rows deleted by one statement of a purge. */
const PURGE_BATCH = 1000;
/** A drain stops after this many messages, so one tick never runs forever. */
const DRAIN_LIMIT = 100;

type Delivery = 'delivered' | 'failed' | 'idle';

/**
 * Delivers the events of the outbox to their asynchronous subscribers.
 *
 * One message is one unit of work: the handler's changes and the "done" mark commit together,
 * so a handler that only writes to this database takes effect exactly once. Anything it does
 * outside the database (a letter, a call to another system) may happen more than once.
 */
export function createOutboxRelay(options: OutboxRelayOptions) {
    const { outbox, bus, uow, clock, logger } = options;
    const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    const retryDelaySec = options.retryDelaySec ?? DEFAULT_RETRY_DELAY_SEC;
    const retentionHour = options.retentionHour ?? DEFAULT_RETENTION_HOUR;
    const lagAlertSec = options.lagAlertSec ?? DEFAULT_LAG_ALERT_SEC;

    async function recordFailure(message: OutboxMessage, error: unknown): Promise<void> {
        const attempt = message.attempts + 1;
        const isGivenUp = attempt >= maxAttempts;
        const retryAt = isGivenUp ? null : new Date(clock.now().getTime() + attempt * retryDelaySec * 1000);
        await outbox.markFailed(message.id, error instanceof Error ? error.message : String(error), retryAt);

        const fields = { subscriber: message.subscriber, eventType: message.event.type, attempt, error };
        if (isGivenUp) {
            logger.error('Event delivery given up', fields);
        } else {
            logger.warning('Event delivery failed', fields);
        }
    }

    async function deliverNext(): Promise<Delivery> {
        let taken: OutboxMessage | null = null;
        try {
            await uow.run(async () => {
                taken = await outbox.takeNext(clock.now());
                if (!taken) {
                    return;
                }
                const { subscriber } = taken;
                // The message may have been stored by older code: bring it to the shape of today.
                const event = bus.upcast(taken.event, taken.eventVersion);
                const handler = bus.asyncHandler(subscriber, event.type);
                if (!handler) {
                    throw new Error(`No handler is registered for ${subscriber} and ${event.type}`);
                }
                const delivery = { id: taken.id };
                await logContext.run({ requestId: taken.requestId ?? randomUUID(), subscriber }, () =>
                    handler(event, delivery),
                );
                await outbox.markDone(taken.id, clock.now());
                logger.debug('Event delivered', { subscriber, eventType: event.type });
            });
        } catch (error) {
            if (!taken) {
                throw error;
            }
            // The unit of work is rolled back, the message is pending again: note the failure outside of it.
            await recordFailure(taken, error);
            return 'failed';
        }
        return taken ? 'delivered' : 'idle';
    }

    /** Runs the work on a timer; a tick is skipped while the previous one is still running. */
    function every(intervalSec: number, failure: string, work: () => Promise<unknown>): () => void {
        let isRunning = false;
        const timer = setInterval(() => {
            if (isRunning) {
                return;
            }
            isRunning = true;
            work()
                .catch((error: unknown) => logger.error(failure, { error }))
                .finally(() => {
                    isRunning = false;
                });
        }, intervalSec * 1000);
        timer.unref();
        return () => clearInterval(timer);
    }

    return {
        /**
         * Delivers what is due, one message at a time, at most `limit` of them; returns how many
         * were delivered. Messages that a delivery publishes are due at once and are taken too.
         */
        async drain(limit = DRAIN_LIMIT): Promise<number> {
            let delivered = 0;
            for (let handled = 0; handled < limit; handled += 1) {
                const result = await deliverNext();
                if (result === 'idle') {
                    break;
                }
                delivered += result === 'delivered' ? 1 : 0;
            }
            return delivered;
        },
        /**
         * Deletes the messages that were delivered longer ago than the retention; returns how many.
         * They are kept that long only to see what happened; nothing reads them again.
         */
        async purge(): Promise<number> {
            const before = new Date(clock.now().getTime() - retentionHour * 3_600_000);
            let purged = 0;
            for (;;) {
                const count = await outbox.purgeDone(before, PURGE_BATCH);
                purged += count;
                if (count < PURGE_BATCH) {
                    return purged;
                }
            }
        },
        /** The size of the outbox and how far it is behind: how long the oldest waiting message has waited. */
        async inspect(): Promise<{ pending: number; done: number; dead: number; lagSec: number }> {
            const { oldestPendingAt, ...counts } = await outbox.stats();
            const lagMs = oldestPendingAt ? clock.now().getTime() - oldestPendingAt.getTime() : 0;
            return { ...counts, lagSec: Math.max(0, Math.round(lagMs / 1000)) };
        },
        /** The messages that were given up on, oldest first. */
        listDead: (limit: number) => outbox.listDead(limit),
        /** Puts a given-up message back to be delivered; false when there is no such one. */
        async retryDead(id: string): Promise<boolean> {
            const isRequeued = await outbox.requeue(id, clock.now());
            if (isRequeued) {
                logger.info('Given-up event requeued');
            }
            return isRequeued;
        },
        /**
         * Looks at the outbox and says in the log what needs attention: messages that were
         * given up on, and messages that wait too long. Silent while all is well.
         */
        async watch(): Promise<void> {
            const { pending, dead, lagSec } = await this.inspect();
            if (dead > 0) {
                logger.warning('Outbox has given-up events', { count: dead });
            }
            if (lagSec > lagAlertSec) {
                logger.warning('Outbox is falling behind', { count: pending, ageSec: lagSec });
            }
        },
        /** Drains on a timer. Returns the stop function. */
        start(intervalSec: number): () => void {
            return every(intervalSec, 'Outbox relay failed', () => this.drain());
        },
        /** Watches on a timer. Returns the stop function. */
        startWatch(intervalSec: number): () => void {
            return every(intervalSec, 'Outbox watch failed', () => this.watch());
        },
        /** Purges on a timer. Returns the stop function. */
        startPurge(intervalSec: number): () => void {
            return every(intervalSec, 'Outbox purge failed', async () => {
                const count = await this.purge();
                if (count > 0) {
                    logger.info('Outbox messages purged', { count });
                }
            });
        },
    };
}

export type OutboxRelay = ReturnType<typeof createOutboxRelay>;
