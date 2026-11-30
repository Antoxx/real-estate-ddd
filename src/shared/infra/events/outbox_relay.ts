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
};

const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_RETRY_DELAY_SEC = 30;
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
                const { subscriber, event } = taken;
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
        /** Drains on a timer. Returns the stop function. */
        start(intervalSec: number): () => void {
            let isDraining = false;
            const timer = setInterval(() => {
                if (isDraining) {
                    return;
                }
                isDraining = true;
                this.drain()
                    .catch((error: unknown) => logger.error('Outbox relay failed', { error }))
                    .finally(() => {
                        isDraining = false;
                    });
            }, intervalSec * 1000);
            timer.unref();
            return () => clearInterval(timer);
        },
    };
}

export type OutboxRelay = ReturnType<typeof createOutboxRelay>;
