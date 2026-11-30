import type { Clock, Delivery, EventCatalog, EventPublisher, EventSubscriber } from '../../application/ports.ts';
import type { DomainEvent, EventHistory, StoredEvent } from '../../kernel/domain_event.ts';
import { logContext } from '../logging/log_context.ts';
import type { OutboxStore } from './outbox.ts';

export type EventHandler = (event: DomainEvent) => Promise<void>;
export type AsyncEventHandler = (event: DomainEvent, delivery: Delivery) => Promise<void>;

export type EventBus = EventPublisher &
    EventSubscriber &
    EventCatalog & {
        /** Brings an event that was stored as `version` to the shape the code works with now. */
        upcast(event: DomainEvent, version: number): DomainEvent;
        /** The handler of an asynchronous subscriber; undefined when it is no longer registered. */
        asyncHandler(subscriber: string, type: string): AsyncEventHandler | undefined;
    };

const FIRST_VERSION = 1;

const asyncKey = (subscriber: string, type: string) => `${subscriber}:${type}`;

/**
 * One bus, two ways to react.
 *
 * A synchronous subscriber is called at once, in the publisher's async context. That context
 * carries the open transaction, so the reaction commits or rolls back with the cause.
 *
 * For an asynchronous subscriber the event is written to the outbox in the same transaction:
 * if the cause rolls back, nothing is ever delivered; if it commits, the relay delivers it later.
 */
export function createEventBus(deps: { outbox: OutboxStore; clock: Clock }): EventBus {
    const syncHandlers = new Map<string, EventHandler[]>();
    const asyncHandlers = new Map<string, AsyncEventHandler>();
    const asyncSubscribers = new Map<string, string[]>();
    const histories = new Map<string, EventHistory>();
    const versionOf = (type: string) => histories.get(type)?.version ?? FIRST_VERSION;

    return {
        /** Adds a handler that runs inside the publisher's unit of work. */
        subscribe(type, handler) {
            syncHandlers.set(type, [...(syncHandlers.get(type) ?? []), handler as EventHandler]);
        },
        /** Adds a handler that runs after the publisher has committed. */
        subscribeAsync(subscriber, type, handler) {
            if (asyncHandlers.has(asyncKey(subscriber, type))) {
                throw new Error(`Subscriber ${subscriber} is already registered for ${type}`);
            }
            asyncHandlers.set(asyncKey(subscriber, type), handler as AsyncEventHandler);
            asyncSubscribers.set(type, [...(asyncSubscribers.get(type) ?? []), subscriber]);
        },
        /** Runs the synchronous handlers in order, then stores the event for the asynchronous ones. */
        async publish(events) {
            for (const event of events) {
                for (const handler of syncHandlers.get(event.type) ?? []) {
                    await handler(event);
                }
            }
            const requestId = logContext.current().requestId ?? null;
            const messages = events.flatMap((event) =>
                (asyncSubscribers.get(event.type) ?? []).map((subscriber) => ({
                    subscriber,
                    event,
                    eventVersion: versionOf(event.type),
                    requestId,
                })),
            );
            if (messages.length > 0) {
                await deps.outbox.add(messages, deps.clock.now());
            }
        },
        /** Remembers the histories; refuses one that has a gap, since an old event could not cross it. */
        declare(declared) {
            for (const history of declared) {
                const { type, version, upcasts = {} } = history;
                if (histories.has(type)) {
                    throw new Error(`The history of ${type} is already declared`);
                }
                if (!Number.isInteger(version) || version < FIRST_VERSION) {
                    throw new Error(`The version of ${type} must be a whole number, ${FIRST_VERSION} or more`);
                }
                for (let from = FIRST_VERSION; from < version; from += 1) {
                    if (!upcasts[from]) {
                        throw new Error(`The history of ${type} has no step from version ${from} to ${from + 1}`);
                    }
                }
                histories.set(type, history);
            }
        },
        /** Applies the steps of the history one by one, from the stored version up to the current one. */
        upcast(event, version) {
            const current = versionOf(event.type);
            if (version > current) {
                // Written by newer code than this: after a rollback, or by a newer instance next to us.
                throw new Error(`${event.type} of version ${version} is newer than this code knows (${current})`);
            }
            let result: StoredEvent = event;
            for (let from = version; from < current; from += 1) {
                result = histories.get(event.type)!.upcasts![from]!(result);
            }
            return result as DomainEvent;
        },
        /** Looks a handler up for the relay. */
        asyncHandler: (subscriber, type) => asyncHandlers.get(asyncKey(subscriber, type)),
    };
}
