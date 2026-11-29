import type { EventSubscriber, Logger } from '../../../../../shared/application/ports.ts';
import type { DealClosed, DealSigned } from '../../../../deal/events.ts';
import type { BookingUseCases } from '../../../application/index.ts';

/** A driving adapter like the HTTP router, only its trigger is an event of the deal context. */
export function subscribeToDealEvents(events: EventSubscriber, useCases: BookingUseCases, logger: Logger): void {
    events.subscribe<DealSigned>('deal.signed', async (event) => {
        if (event.lease) {
            await useCases.blockPropertyForLease({
                propertyId: event.propertyId,
                range: event.lease,
                ref: event.dealId,
            });
        }
    });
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
