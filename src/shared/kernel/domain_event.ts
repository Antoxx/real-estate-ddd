/**
 * A fact that already happened in the domain, named in the past tense: `deal.signed`.
 * Plain immutable data: an event must survive JSON, like a snapshot does.
 */
export type DomainEvent = {
    readonly type: string;
};

/** An event as it was once stored: whatever fields its shape had at that time. */
export type StoredEvent = Readonly<Record<string, unknown>>;

/**
 * How the shape of one event type has changed over time. An event may wait in the outbox across
 * a deployment, so the code that reads it may be newer than the code that wrote it. The context
 * that owns the event keeps this history, and with it a stored event of any age can be brought
 * to the shape the code works with now.
 */
export type EventHistory = {
    readonly type: string;
    /** The version of the shape the code records now. The first one is 1. */
    readonly version: number;
    /**
     * `upcasts[n]` turns an event of version n into version n + 1. There is one for every
     * version before the current one, so that an event climbs to the present step by step.
     */
    readonly upcasts?: Readonly<Record<number, (event: StoredEvent) => StoredEvent>>;
};
