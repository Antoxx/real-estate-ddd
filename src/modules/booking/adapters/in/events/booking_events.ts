import type { EventSubscriber } from '../../../../../shared/application/ports.ts';
import type { BookingUseCases } from '../../../application/index.ts';
import type { BookingCancelled, BookingPaymentDue } from '../../../events.ts';

const SUBSCRIBER = 'booking';

/**
 * The module listens to its own events to move money: to charge for an agreed stay and to pay a
 * refund. Asynchronously: a call to the payment provider must not sit inside the transaction of
 * the booking or of the cancellation. The id of the delivery is the same on every retry, so it
 * is the key that keeps the provider from moving the money twice.
 */
export function subscribeToBookingEvents(events: EventSubscriber, useCases: BookingUseCases): void {
    events.subscribeAsync<BookingPaymentDue>(SUBSCRIBER, 'booking.payment_due', (event, delivery) =>
        useCases.payForStay({ bookingId: event.bookingId, idempotencyKey: `charge:${delivery.id}` }),
    );
    events.subscribeAsync<BookingCancelled>(SUBSCRIBER, 'booking.cancelled', (event, delivery) =>
        useCases.refundCancelledStay({
            bookingId: event.bookingId,
            guestId: event.guestId,
            amount: event.refund,
            idempotencyKey: `refund:${delivery.id}`,
        }),
    );
}
