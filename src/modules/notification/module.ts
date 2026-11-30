import type { EventSubscriber } from '../../shared/application/ports.ts';
import type { ListingFacade } from '../listing/index.ts';
import { subscribeToBookingEvents } from './adapters/in/events/booking_events.ts';
import { subscribeToDealEvents } from './adapters/in/events/deal_events.ts';
import { hostDirectory } from './adapters/out/host_directory.ts';
import { notificationUseCases } from './application/index.ts';
import type { Notifier } from './application/ports.ts';

export type NotificationModuleDeps = {
    notifier: Notifier;
    listing: ListingFacade;
    events: EventSubscriber;
};

/**
 * Wires the context. It has no domain of its own, no storage and no HTTP: it only reacts to
 * what the other contexts announce.
 */
export function createNotificationModule({ events, listing, notifier }: NotificationModuleDeps): void {
    const useCases = notificationUseCases({ notifier, hosts: hostDirectory(listing) });
    subscribeToDealEvents(events, useCases);
    subscribeToBookingEvents(events, useCases);
}
