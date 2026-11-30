import type { EventSubscriber } from '../../../../../shared/application/ports.ts';
import { asId } from '../../../../../shared/kernel/ids.ts';
import type { LeaseDatesBlocked, LeaseDatesRefused } from '../../../../booking/events.ts';
import type { DealUseCases } from '../../../application/index.ts';

const SUBSCRIBER = 'deal';

/**
 * The answers of the booking context in the lease signing saga. The reference the dates were
 * asked under is the id of the deal.
 */
export function subscribeToBookingEvents(events: EventSubscriber, useCases: DealUseCases): void {
    events.subscribeAsync<LeaseDatesBlocked>(SUBSCRIBER, 'booking.lease_dates_blocked', (event) =>
        useCases.confirmLeaseSigning(asId<'Deal'>(event.ref)),
    );
    events.subscribeAsync<LeaseDatesRefused>(SUBSCRIBER, 'booking.lease_dates_refused', (event) =>
        useCases.abortLeaseSigning(asId<'Deal'>(event.ref), event.reason),
    );
}
