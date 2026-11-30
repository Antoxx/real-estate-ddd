import type { ListingId } from '../../../../shared/kernel/ids.ts';
import type { Calendar } from '../../domain/calendar.ts';
import { blockForLease, releaseLeaseBlock, type LeaseRequest } from '../../domain/lease_block.ts';
import type { BookingContext } from '../ports.ts';

const loadCalendars = (ctx: BookingContext, listingIds: ListingId[]): Promise<Calendar[]> =>
    Promise.all(listingIds.map((listingId) => ctx.calendars.get(listingId)));

/** Saves the calendars that changed and announces what they recorded. */
async function saveChanged(ctx: BookingContext, calendars: Calendar[]): Promise<void> {
    for (const calendar of calendars) {
        const events = calendar.pullEvents();
        if (events.length > 0) {
            await ctx.calendars.save(calendar);
            await ctx.events.publish(events);
        }
    }
}

/**
 * A step of the lease signing saga: somebody asks to take the term of a lease out of short-term
 * booking. It never fails for a business reason: a refusal is an answer, published as an event
 * just like a success, because the one who asked has already committed and waits for either.
 */
export const reserveDatesForLease =
    (ctx: BookingContext) =>
    (lease: LeaseRequest): Promise<void> =>
        ctx.uow.run(async () => {
            const listings = await ctx.listings.listShortTermByProperty(lease.propertyId);
            const open = listings.filter((listing) => !listing.isClosed).map((listing) => listing.id);
            const calendars = await loadCalendars(ctx, open);

            const outcome = blockForLease(calendars, lease, ctx.clock.now());

            await saveChanged(ctx, calendars);
            await ctx.events.publish([outcome]);
        });

/**
 * The compensation of the step above: the lease was not signed after all, so its term is free
 * again. Safe to call when nothing was blocked and safe to call twice.
 */
export const releaseDatesOfLease =
    (ctx: BookingContext) =>
    (input: Pick<LeaseRequest, 'propertyId' | 'ref'>): Promise<void> =>
        ctx.uow.run(async () => {
            const listings = await ctx.listings.listShortTermByProperty(input.propertyId);
            const calendars = await loadCalendars(
                ctx,
                listings.map((listing) => listing.id),
            );

            releaseLeaseBlock(calendars, input.ref);

            await saveChanged(ctx, calendars);
        });
