import type { DateRange } from '../../../../shared/kernel/dates.ts';
import type { PropertyId } from '../../../../shared/kernel/ids.ts';
import type { BookingContext } from '../ports.ts';

/**
 * A lease is signed: its term is taken out of short-term booking on every listing of the property
 * that is still open. Fails with `dates_unavailable` when a guest already holds dates inside the
 * term: a stay that was promised wins over a lease that is being signed.
 */
export const blockPropertyForLease =
    (ctx: BookingContext) =>
    (input: { propertyId: PropertyId; range: DateRange; ref: string }): Promise<void> =>
        ctx.uow.run(async () => {
            for (const listing of await ctx.listings.listShortTermByProperty(input.propertyId)) {
                if (listing.isClosed) {
                    continue;
                }
                const calendar = await ctx.calendars.get(listing.id);
                calendar.reserve(
                    { ref: input.ref, kind: 'block', range: input.range, expiresAt: null },
                    ctx.clock.now(),
                );
                await ctx.calendars.save(calendar);
                await ctx.events.publish(calendar.pullEvents());
            }
        });
