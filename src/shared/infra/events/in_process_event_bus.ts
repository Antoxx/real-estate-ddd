import type { EventPublisher, EventSubscriber } from '../../application/ports.ts';
import type { DomainEvent } from '../../kernel/domain_event.ts';

type Handler = (event: DomainEvent) => Promise<void>;

/**
 * Delivers an event to its subscribers at once, one by one, in the publisher's async context.
 * That context carries the open transaction, so the reactions commit or roll back with the cause.
 */
export function createInProcessEventBus(): EventPublisher & EventSubscriber {
    const handlers = new Map<string, Handler[]>();

    return {
        /** Adds a handler for one event type. */
        subscribe(type, handler) {
            handlers.set(type, [...(handlers.get(type) ?? []), handler as Handler]);
        },
        /** Runs the handlers of every event in order; the first failure stops the delivery. */
        async publish(events) {
            for (const event of events) {
                for (const handler of handlers.get(event.type) ?? []) {
                    await handler(event);
                }
            }
        },
    };
}
