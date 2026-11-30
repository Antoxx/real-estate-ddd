import type { Actor } from '../../../../shared/application/ports.ts';
import { toLocalDate, type LocalDate } from '../../../../shared/kernel/dates.ts';
import { forbidden, notFound } from '../../../../shared/kernel/errors.ts';
import type { BookingId, PropertyId } from '../../../../shared/kernel/ids.ts';
import type { Booking, BookingSnapshot } from '../../domain/booking.ts';
import type { CancelledBy } from '../../domain/events.ts';
import { cancelStay } from '../../domain/stay.ts';
import type { BookingContext } from '../ports.ts';

async function cancel(ctx: BookingContext, booking: Booking, by: CancelledBy, today: LocalDate): Promise<void> {
    const calendar = await ctx.calendars.get(booking.listingId);
    cancelStay(booking, calendar, by, today);
    await ctx.calendars.save(calendar);
    await ctx.events.publish(calendar.pullEvents());
    await ctx.bookings.save(booking);
    // The refund is not paid here: `booking.cancelled` carries it, and it is paid after the commit.
    await ctx.events.publish(booking.pullEvents());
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
            const isGuest = booking.guestId === actor.accountId;
            if (!isGuest && !(await ctx.listings.canManage(booking.listingId, actor.accountId))) {
                throw forbidden('Only the guest or the host cancels a booking');
            }
            await cancel(ctx, booking, isGuest ? 'guest' : 'host', toLocalDate(ctx.clock.now()));
            return booking.toSnapshot();
        });

/**
 * The property is sold: the new owner did not promise these stays, so those that have not ended
 * by `from` are cancelled on every short-term listing of the property. Returns how many.
 */
export const cancelStaysOfSoldProperty =
    (ctx: BookingContext) =>
    (input: { propertyId: PropertyId; from: LocalDate }): Promise<number> =>
        ctx.uow.run(async () => {
            let cancelled = 0;
            for (const listing of await ctx.listings.listShortTermByProperty(input.propertyId)) {
                const bookings = await ctx.bookings.findActiveByListing(listing.id);
                for (const booking of bookings.filter((active) => active.range.to > input.from)) {
                    await cancel(ctx, booking, 'property_sold', input.from);
                    cancelled += 1;
                }
            }
            return cancelled;
        });
