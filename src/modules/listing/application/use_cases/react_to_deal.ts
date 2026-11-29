import type { ListingId, PropertyId } from '../../../../shared/kernel/ids.ts';
import type { Listing } from '../../domain/listing.ts';
import { closeForSale, withdrawForLease } from '../../domain/portfolio.ts';
import type { ListingContext } from '../ports.ts';

async function saveAll(ctx: ListingContext, listings: Listing[]): Promise<void> {
    for (const listing of listings) {
        await ctx.listings.save(listing);
        await ctx.events.publish(listing.pullEvents());
    }
}

/**
 * A lease is signed. Nobody is asked for a permission: the parties of the deal have already agreed.
 * Which listings leave the market is decided by the domain service.
 */
export const withdrawLeasedProperty =
    (ctx: ListingContext) =>
    (input: { propertyId: PropertyId; leasedListingId: ListingId }): Promise<void> =>
        ctx.uow.run(async () => {
            const listings = await ctx.listings.findByProperty(input.propertyId);
            await saveAll(ctx, withdrawForLease(listings, input.leasedListingId));
        });

/** The property is sold: everything the previous owner offered ends. */
export const closeListingsOfSoldProperty =
    (ctx: ListingContext) =>
    (propertyId: PropertyId): Promise<void> =>
        ctx.uow.run(async () => {
            await saveAll(ctx, closeForSale(await ctx.listings.findByProperty(propertyId)));
        });
