import type { Delivery, EventSubscriber } from '../../../../../shared/application/ports.ts';
import type {
    BookingCancelled,
    BookingConfirmed,
    BookingExpired,
    BookingPaymentFailed,
    BookingRejected,
    BookingRequested,
} from '../../../../booking/events.ts';
import type { NotificationUseCases } from '../../../application/index.ts';
import type { Template } from '../../../application/ports.ts';
import { idempotencyKeyOf, SUBSCRIBER } from './subscriber.ts';

type BookingNews =
    BookingPaymentFailed | BookingRequested | BookingConfirmed | BookingRejected | BookingExpired | BookingCancelled;

/** Who hears about a stay: the side that did not cause the news. */
export function subscribeToBookingEvents(events: EventSubscriber, useCases: NotificationUseCases): void {
    const tellGuest = (template: Template) => (event: BookingNews, delivery: Delivery) =>
        useCases.notifyAccount({
            recipientId: event.guestId,
            template,
            subject: event.bookingId,
            idempotencyKey: idempotencyKeyOf(delivery),
        });
    const tellHost = (template: Template) => (event: BookingNews, delivery: Delivery) =>
        useCases.notifyHost({
            listingId: event.listingId,
            template,
            subject: event.bookingId,
            idempotencyKey: idempotencyKeyOf(delivery),
        });

    events.subscribeAsync<BookingRequested>(SUBSCRIBER, 'booking.requested', tellHost('booking_requested'));
    events.subscribeAsync<BookingConfirmed>(SUBSCRIBER, 'booking.confirmed', tellGuest('booking_confirmed'));
    events.subscribeAsync<BookingPaymentFailed>(
        SUBSCRIBER,
        'booking.payment_failed',
        tellGuest('booking_payment_failed'),
    );
    events.subscribeAsync<BookingRejected>(SUBSCRIBER, 'booking.rejected', tellGuest('booking_rejected'));
    events.subscribeAsync<BookingExpired>(SUBSCRIBER, 'booking.expired', tellGuest('booking_expired'));
    events.subscribeAsync<BookingCancelled>(SUBSCRIBER, 'booking.cancelled', (event, delivery) => {
        if (event.by === 'guest') {
            return tellHost('booking_cancelled_by_guest')(event, delivery);
        }
        const template = event.by === 'host' ? 'booking_cancelled_by_host' : 'booking_cancelled_property_sold';
        return tellGuest(template)(event, delivery);
    });
}
