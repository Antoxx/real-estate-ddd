import type { EventSubscriber } from '../../../../../shared/application/ports.ts';
import type { DealUseCases } from '../../../application/index.ts';
import type { DealPaymentDue } from '../../../events.ts';

const SUBSCRIBER = 'deal';

/**
 * The module listens to its own event to charge the applicant. Asynchronously: a call to the
 * payment provider must not sit inside the transaction of the request. The id of the delivery
 * is the same on every retry, so it is the key that keeps the provider from charging twice.
 */
export function subscribeToDealEvents(events: EventSubscriber, useCases: DealUseCases): void {
    events.subscribeAsync<DealPaymentDue>(SUBSCRIBER, 'deal.payment_due', (event, delivery) =>
        useCases.payForClosing({ dealId: event.dealId, idempotencyKey: `charge:${delivery.id}` }),
    );
}
