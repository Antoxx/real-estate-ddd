import type { DomainEvent, EventHistory } from '../kernel/domain_event.ts';
import type { AccountId } from '../kernel/ids.ts';

/** Who performs a use case. Comes from the inbound adapter. */
export type Actor = {
    readonly accountId: AccountId;
};

export type Clock = {
    now(): Date;
};

/**
 * A transaction boundary. Everything the callback saves is committed together or not at all,
 * as far as the persistence adapter can guarantee it. A nested call joins the outer one.
 */
export type UnitOfWork = {
    run<T>(work: () => Promise<T>): Promise<T>;
};

/**
 * Where a use case announces what its aggregate recorded. Synchronous subscribers run before
 * `publish` returns and inside the caller's unit of work: if one of them fails, the whole
 * operation fails. For asynchronous subscribers the event is stored in the same unit of work
 * and delivered after it commits. Call it inside `uow.run`.
 */
export type EventPublisher = {
    publish(events: readonly DomainEvent[]): Promise<void>;
};

/**
 * Where a context that publishes events declares how their shapes have changed. An event type
 * that is never declared has had one shape only: version 1.
 */
export type EventCatalog = {
    declare(histories: readonly EventHistory[]): void;
};

/**
 * One delivery of an event to an asynchronous subscriber. `id` stays the same however many times
 * the delivery is retried, and differs for every event and subscriber: an idempotency key for
 * whatever the handler does outside of this database.
 */
export type Delivery = {
    readonly id: string;
};

/** Where a driving adapter of a module signs up for the events of another module. */
export type EventSubscriber = {
    /**
     * The handler runs inside the publisher's unit of work and may refuse the whole operation.
     * For reactions that must be consistent with the cause at once.
     */
    subscribe<E extends DomainEvent>(type: E['type'], handler: (event: E) => Promise<void>): void;
    /**
     * The handler runs after the publisher has committed, in a unit of work of its own, and is
     * retried when it fails: at least once, so it must tolerate a repeat. It cannot refuse the
     * operation that caused the event. `subscriber` names the reaction and must stay stable:
     * deliveries are tracked under it.
     */
    subscribeAsync<E extends DomainEvent>(
        subscriber: string,
        type: E['type'],
        handler: (event: E, delivery: Delivery) => Promise<void>,
    ): void;
};

/** The closed dictionary of log fields. A new field is added here first, not at the call site. */
export type LogFields = {
    requestId?: string;
    accountId?: string;
    module?: string;
    method?: string;
    path?: string;
    status?: number;
    durationMs?: number;
    port?: number;
    paymentProvider?: string;
    count?: number;
    subscriber?: string;
    eventType?: string;
    attempt?: number;
    ageSec?: number;
    error?: unknown;
};

/**
 * The message is a short constant phrase; everything variable goes into the fields.
 * `error` is a failure on our side, `warning` is unexpected but survived.
 */
export type Logger = {
    debug(message: string, fields?: LogFields): void;
    info(message: string, fields?: LogFields): void;
    warning(message: string, fields?: LogFields): void;
    error(message: string, fields?: LogFields): void;
    /** A logger that adds the given fields to every record. */
    with(fields: LogFields): Logger;
};
