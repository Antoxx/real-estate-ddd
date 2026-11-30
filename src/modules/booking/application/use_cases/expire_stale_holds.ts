import { expireStay } from '../../domain/stay.ts';
import type { BookingContext } from '../ports.ts';

/** Run on a timer: requests the owner did not answer in time expire and free their dates. */
export const expireStaleHolds = (ctx: BookingContext) => async (): Promise<number> => {
    const now = ctx.clock.now();
    let expired = 0;
    for (const stale of await ctx.bookings.findExpiredHolds(now)) {
        // One transaction per booking: a failure on one request does not keep the others held.
        await ctx.uow.run(async () => {
            const booking = await ctx.bookings.findById(stale.id);
            if (!booking) {
                return;
            }
            const calendar = await ctx.calendars.get(booking.listingId);
            if (!expireStay(booking, calendar, now)) {
                return;
            }
            await ctx.calendars.save(calendar);
            await ctx.events.publish(calendar.pullEvents());
            await ctx.bookings.save(booking);
            await ctx.events.publish(booking.pullEvents());
            expired += 1;
        });
    }
    return expired;
};
