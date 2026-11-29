import type { EventSubscriber } from '../../../../../shared/application/ports.ts';
import type { DealClosed, DealSigned } from '../../../../deal/events.ts';
import type { ListingUseCases } from '../../../application/index.ts';

/** A driving adapter like the HTTP router, only its trigger is an event of the deal context. */
export function subscribeToDealEvents(events: EventSubscriber, useCases: ListingUseCases): void {
    events.subscribe<DealSigned>('deal.signed', async (event) => {
        if (event.lease) {
            await useCases.withdrawLeasedProperty({
                propertyId: event.propertyId,
                leasedListingId: event.listingId,
            });
        }
    });
    events.subscribe<DealClosed>('deal.closed', async (event) => {
        if (event.kind === 'purchase') {
            await useCases.closeListingsOfSoldProperty(event.propertyId);
        }
    });
}
