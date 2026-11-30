import { refusalOf } from '../../../../shared/application/payment.ts';
import type { BookingId } from '../../../../shared/kernel/ids.ts';
import { failStayPayment } from '../../domain/stay.ts';
import type { BookingContext } from '../ports.ts';

/**
 * Charges the guest for a stay that waits for its payment, and takes the answer: paid, the stay
 * is confirmed; refused, the stay is over and its dates are free. It runs after the stay has
 * committed, so a refusal cannot be an exception that undoes the stay: it is a step the stay
 * itself announces.
 *
 * It may run again for the same stay: after a lost answer the provider is asked with the same
 * key and takes nothing new; after the outcome is recorded the stay no longer waits, and nothing
 * happens. A failure that is not a refusal is thrown, and the delivery is tried again.
 */
export const payForStay =
    (ctx: BookingContext) =>
    (input: { bookingId: BookingId; idempotencyKey: string }): Promise<void> =>
        ctx.uow.run(async () => {
            const booking = await ctx.bookings.findById(input.bookingId);
            if (!booking?.isAwaitingPayment) {
                return;
            }
            const refusal = await refusalOf(
                ctx.payments.charge({
                    payerId: booking.guestId,
                    amount: booking.total,
                    reference: booking.id,
                    idempotencyKey: input.idempotencyKey,
                }),
            );
            if (refusal) {
                const calendar = await ctx.calendars.get(booking.listingId);
                failStayPayment(booking, calendar, refusal);
                await ctx.calendars.save(calendar);
                await ctx.events.publish(calendar.pullEvents());
            } else {
                booking.settlePayment();
            }
            await ctx.bookings.save(booking);
            await ctx.events.publish(booking.pullEvents());
        });
