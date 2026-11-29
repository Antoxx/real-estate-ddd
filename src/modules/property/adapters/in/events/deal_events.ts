import type { EventSubscriber } from '../../../../../shared/application/ports.ts';
import type { DealClosed } from '../../../../deal/events.ts';
import type { PropertyUseCases } from '../../../application/index.ts';

/** A driving adapter like the HTTP router, only its trigger is an event of the deal context. */
export function subscribeToDealEvents(events: EventSubscriber, useCases: PropertyUseCases): void {
    events.subscribe<DealClosed>('deal.closed', async (event) => {
        if (event.kind === 'purchase') {
            await useCases.transferOwnership(event.propertyId, event.applicantId);
        }
    });
}
