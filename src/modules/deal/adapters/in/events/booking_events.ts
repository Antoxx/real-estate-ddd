import type { EventSubscriber } from '../../../../../shared/application/ports.ts';
import type { LeaseDatesBlocked, LeaseDatesRefused } from '../../../../booking/events.ts';
import type { DealUseCases } from '../../../application/index.ts';

const SUBSCRIBER = 'deal';

/**
 * The answers of the booking context in the lease signing saga. The reference the dates were
 * asked under names the deal and the attempt to sign it.
 */
export function subscribeToBookingEvents(events: EventSubscriber, useCases: DealUseCases): void {
    events.subscribeAsync<LeaseDatesBlocked>(SUBSCRIBER, 'booking.lease_dates_blocked', (event) =>
        useCases.confirmLeaseSigning(event.ref),
    );
    events.subscribeAsync<LeaseDatesRefused>(SUBSCRIBER, 'booking.lease_dates_refused', (event) =>
        useCases.abortLeaseSigning(event.ref, event.reason),
    );
}
