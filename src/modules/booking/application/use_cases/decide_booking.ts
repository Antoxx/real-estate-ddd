import type { Actor } from '../../../../shared/application/ports.ts';
import { notFound } from '../../../../shared/kernel/errors.ts';
import type { BookingId } from '../../../../shared/kernel/ids.ts';
import type { BookingSnapshot } from '../../domain/booking.ts';
import { assertHost } from '../../domain/participants.ts';
import { acceptStay, rejectStay } from '../../domain/stay.ts';
import type { BookingContext } from '../ports.ts';

/**
 * The owner or their agent answers a booking request. An accepted stay waits for its payment:
 * `booking.payment_due` asks for the money after the commit.
 */
export const decideBooking =
    (ctx: BookingContext) =>
    (actor: Actor, id: BookingId, decision: 'confirm' | 'reject'): Promise<BookingSnapshot> =>
        ctx.uow.run(async () => {
            const booking = await ctx.bookings.findById(id);
            if (!booking) {
                throw notFound('Booking', id);
            }
            await assertHost(booking, actor.accountId, ctx.listings);

            const calendar = await ctx.calendars.get(booking.listingId);
            if (decision === 'confirm') {
                acceptStay(booking, calendar, ctx.clock.now());
            } else {
                rejectStay(booking, calendar);
            }

            await ctx.calendars.save(calendar);

            await ctx.events.publish(calendar.pullEvents());
            await ctx.bookings.save(booking);
            await ctx.events.publish(booking.pullEvents());
            return booking.toSnapshot();
        });
