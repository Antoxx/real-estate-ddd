import type { EventSubscriber } from '../../../../../shared/application/ports.ts';
import type { BookingUseCases } from '../../../application/index.ts';
import type { BookingCancelled } from '../../../events.ts';

const SUBSCRIBER = 'booking';

/**
 * The module listens to its own event to pay a refund. Asynchronously: a call to the payment
 * provider must not sit inside the transaction of the cancellation, and must not be able to undo it.
 */
export function subscribeToBookingEvents(events: EventSubscriber, useCases: BookingUseCases): void {
    events.subscribeAsync<BookingCancelled>(SUBSCRIBER, 'booking.cancelled', (event, delivery) =>
        useCases.refundCancelledStay({
            bookingId: event.bookingId,
            guestId: event.guestId,
            amount: event.refund,
            idempotencyKey: `refund:${delivery.id}`,
        }),
    );
}
