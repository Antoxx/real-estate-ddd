import type { DomainEvent } from '../../kernel/domain_event.ts';

/** An event that waits to be delivered to one asynchronous subscriber. */
export type OutboxMessage = {
    id: string;
    subscriber: string;
    event: DomainEvent;
    /** The version of the shape the event was stored in; see `EventHistory`. */
    eventVersion: number;
    /** The request that caused the event, to keep its id in the logs of the delivery. */
    requestId: string | null;
    /** How many deliveries have failed so far. */
    attempts: number;
};

export type NewOutboxMessage = Pick<OutboxMessage, 'subscriber' | 'event' | 'eventVersion' | 'requestId'>;

export type OutboxStats = {
    pending: number;
    done: number;
    dead: number;
    /** When the oldest message that still waits was published; null when nothing waits. */
    oldestPendingAt: Date | null;
};

/** A message that was given up on, with what is needed to find out why. */
export type DeadMessage = {
    id: string;
    subscriber: string;
    event: DomainEvent;
    eventVersion: number;
    requestId: string | null;
    attempts: number;
    lastError: string | null;
    createdAt: Date;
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
    /** How many messages there are in each state, and how long the oldest one has been waiting. */
    stats(): Promise<OutboxStats>;
    /** The messages that were given up on, oldest first. */
    listDead(limit: number): Promise<DeadMessage[]>;
    /**
     * Puts a given-up message back to be delivered, with its attempts counted from zero.
     * Returns false when there is no such message or it was not given up on.
     */
    requeue(id: string, now: Date): Promise<boolean>;
};
