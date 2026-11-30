import type { DomainEvent } from '../../kernel/domain_event.ts';

/** An event that waits to be delivered to one asynchronous subscriber. */
export type OutboxMessage = {
    id: string;
    subscriber: string;
    event: DomainEvent;
    /** The request that caused the event, to keep its id in the logs of the delivery. */
    requestId: string | null;
    /** How many deliveries have failed so far. */
    attempts: number;
};

export type NewOutboxMessage = Pick<OutboxMessage, 'subscriber' | 'event' | 'requestId'>;

export type OutboxStats = {
    pending: number;
    done: number;
    dead: number;
};

/**
 * The table of pending deliveries. `add` and `takeNext` join the open unit of work: a message is
 * stored with the change that caused it, and it is marked done with the work of its handler.
 */
export type OutboxStore = {
    add(messages: NewOutboxMessage[], now: Date): Promise<void>;
    /**
     * The oldest pending message that is due, locked until the unit of work ends so that
     * another relay skips it; null when nothing is due.
     */
    takeNext(now: Date): Promise<OutboxMessage | null>;
    markDone(id: string, now: Date): Promise<void>;
    /** Records a failed delivery; `retryAt` null means the message is given up on. */
    markFailed(id: string, error: string, retryAt: Date | null): Promise<void>;
    /**
     * Deletes delivered messages that were processed before `before`, at most `limit` of them;
     * returns how many. Pending and given-up messages are never deleted: the first are still to
     * be delivered, the second are evidence.
     */
    purgeDone(before: Date, limit: number): Promise<number>;
    /** How many messages there are in each state. For tests and for whoever investigates. */
    stats(): Promise<OutboxStats>;
};
