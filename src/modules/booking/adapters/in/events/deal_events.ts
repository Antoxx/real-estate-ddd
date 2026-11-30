import type { EventSubscriber, Logger } from '../../../../../shared/application/ports.ts';
import type {
    DealClosed,
    LeaseDatesNotNeeded,
    LeaseSigningFailed,
    LeaseSigningStarted,
} from '../../../../deal/events.ts';
import type { BookingUseCases } from '../../../application/index.ts';

const SUBSCRIBER = 'booking';

/** A driving adapter like the HTTP router, only its trigger is an event of the deal context. */
export function subscribeToDealEvents(events: EventSubscriber, useCases: BookingUseCases, logger: Logger): void {
    // The lease signing saga: this context reserves the dates in a transaction of its own and
    // answers with an event, so these subscriptions are asynchronous.
    events.subscribeAsync<LeaseSigningStarted>(SUBSCRIBER, 'deal.lease_signing_started', (event) =>
        useCases.reserveDatesForLease({ propertyId: event.propertyId, ref: event.reservationRef, range: event.lease }),
    );
    const release = (event: LeaseSigningFailed | LeaseDatesNotNeeded) =>
        useCases.releaseDatesOfLease({ propertyId: event.propertyId, ref: event.reservationRef });
    events.subscribeAsync<LeaseSigningFailed>(SUBSCRIBER, 'deal.lease_signing_failed', release);
    events.subscribeAsync<LeaseDatesNotNeeded>(SUBSCRIBER, 'deal.lease_dates_not_needed', release);

    // A sale ends the stays at once, in the transaction of the deal.
    events.subscribe<DealClosed>('deal.closed', async (event) => {
        if (event.kind !== 'purchase') {
            return;
        }
        const count = await useCases.cancelStaysOfSoldProperty({
            propertyId: event.propertyId,
            from: event.closedOn,
        });
        if (count > 0) {
            logger.info('Stays of a sold property cancelled', { count });
        }
    });
}
