import type { Delivery, EventSubscriber } from '../../../../../shared/application/ports.ts';
import type { DealClosed, DealClosingFailed, DealSigned, LeaseSigningFailed } from '../../../../deal/events.ts';
import type { NotificationUseCases } from '../../../application/index.ts';
import type { Template } from '../../../application/ports.ts';
import { idempotencyKeyOf, SUBSCRIBER } from './subscriber.ts';

type DealNews = DealSigned | LeaseSigningFailed | DealClosingFailed | DealClosed;

/**
 * Asynchronous subscriptions: a notification must not slow a deal down, must not be able to
 * refuse it, and must not be sent for a deal that was rolled back.
 */
export function subscribeToDealEvents(events: EventSubscriber, useCases: NotificationUseCases): void {
    const tellApplicant = (template: Template) => (event: DealNews, delivery: Delivery) =>
        useCases.notifyAccount({
            recipientId: event.applicantId,
            template,
            subject: event.dealId,
            idempotencyKey: idempotencyKeyOf(delivery),
        });

    events.subscribeAsync<DealSigned>(SUBSCRIBER, 'deal.signed', tellApplicant('deal_signed'));
    events.subscribeAsync<LeaseSigningFailed>(
        SUBSCRIBER,
        'deal.lease_signing_failed',
        tellApplicant('deal_signing_failed'),
    );
    events.subscribeAsync<DealClosingFailed>(SUBSCRIBER, 'deal.closing_failed', tellApplicant('deal_closing_failed'));
    events.subscribeAsync<DealClosed>(SUBSCRIBER, 'deal.closed', tellApplicant('deal_closed'));
}
