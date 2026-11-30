import type { EventSubscriber } from '../../shared/application/ports.ts';
import { subscribeToDealEvents } from './adapters/in/events/deal_events.ts';
import { notificationUseCases } from './application/index.ts';
import type { Notifier } from './application/ports.ts';

export type NotificationModuleDeps = {
    notifier: Notifier;
    events: EventSubscriber;
};

/**
 * Wires the context. It has no domain of its own, no storage and no HTTP: it only reacts to
 * what the other contexts announce.
 */
export function createNotificationModule({ events, ...ctx }: NotificationModuleDeps): void {
    subscribeToDealEvents(events, notificationUseCases(ctx));
}
