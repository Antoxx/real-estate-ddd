import type { Actor } from '../../../../shared/application/ports.ts';
import type { LocalDate } from '../../../../shared/kernel/dates.ts';
import { forbidden, notFound } from '../../../../shared/kernel/errors.ts';
import type { BookingId, ListingId } from '../../../../shared/kernel/ids.ts';
import type { Booking, BookingSnapshot } from '../../domain/booking.ts';
import type { BookingContext } from '../ports.ts';

async function cancel(ctx: BookingContext, booking: Booking): Promise<void> {
    const calendar = await ctx.calendars.get(booking.listingId);
    booking.cancel();
    calendar.release(booking.id);
    await ctx.calendars.save(calendar);
    await ctx.bookings.save(booking);
    // A refund of a paid booking belongs here once payments are real.
}

/** The guest, the owner or the owner's agent calls a booking off. */
export const cancelBooking =
    (ctx: BookingContext) =>
    (actor: Actor, id: BookingId): Promise<BookingSnapshot> =>
        ctx.uow.run(async () => {
            const booking = await ctx.bookings.findById(id);
            if (!booking) {
                throw notFound('Booking', id);
            }
            const isAllowed =
                booking.guestId === actor.accountId ||
                (await ctx.listings.canManage(booking.listingId, actor.accountId));
            if (!isAllowed) {
                throw forbidden('Only the guest or the host cancels a booking');
            }
            await cancel(ctx, booking);
            return booking.toSnapshot();
        });

/** Called when the property is sold: stays that have not ended by `from` are cancelled. */
export const cancelFutureBookings =
    (ctx: BookingContext) =>
    (listingId: ListingId, from: LocalDate): Promise<number> =>
        ctx.uow.run(async () => {
            const bookings = await ctx.bookings.findActiveByListing(listingId);
            const future = bookings.filter((booking) => booking.range.to > from);
            for (const booking of future) {
                await cancel(ctx, booking);
            }
            return future.length;
        });
