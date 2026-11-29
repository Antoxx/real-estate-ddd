import type { DateRange } from '../../../../shared/kernel/dates.ts';
import type { ListingId } from '../../../../shared/kernel/ids.ts';
import type { BookingContext } from '../ports.ts';

/**
 * Takes dates out of short-term booking for another reason, for example a signed lease.
 * Fails with `dates_unavailable` when a hold or a booking is already inside the range.
 */
export const blockDates =
    (ctx: BookingContext) =>
    (listingId: ListingId, range: DateRange, ref: string): Promise<void> =>
        ctx.uow.run(async () => {
            const calendar = await ctx.calendars.get(listingId);
            calendar.reserve({ ref, kind: 'block', range, expiresAt: null }, ctx.clock.now());
            await ctx.calendars.save(calendar);
        });
