import type { EventSubscriber } from '../../../../../shared/application/ports.ts';
import type { DealClosed, DealSigned } from '../../../../deal/events.ts';
import type { NotificationUseCases } from '../../../application/index.ts';

const SUBSCRIBER = 'notification';

/**
 * Asynchronous subscriptions: a notification must not slow a deal down, must not be able to
 * refuse it, and must not be sent for a deal that was rolled back.
 */
export function subscribeToDealEvents(events: EventSubscriber, useCases: NotificationUseCases): void {
    events.subscribeAsync<DealSigned>(SUBSCRIBER, 'deal.signed', (event) =>
        useCases.notifyApplicant({ applicantId: event.applicantId, dealId: event.dealId, template: 'deal_signed' }),
    );
    events.subscribeAsync<DealClosed>(SUBSCRIBER, 'deal.closed', (event) =>
        useCases.notifyApplicant({ applicantId: event.applicantId, dealId: event.dealId, template: 'deal_closed' }),
    );
}
