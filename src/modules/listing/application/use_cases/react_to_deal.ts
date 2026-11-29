import type { ListingId, PropertyId } from '../../../../shared/kernel/ids.ts';
import type { ListingContext } from '../ports.ts';

/**
 * A lease is signed: the leased listing is closed, and the property is no longer offered by the
 * night, so its published short-term listings are suspended. Nobody is asked for a permission:
 * the parties of the deal have already agreed.
 */
export const withdrawLeasedProperty =
    (ctx: ListingContext) =>
    (input: { propertyId: PropertyId; leasedListingId: ListingId }): Promise<void> =>
        ctx.uow.run(async () => {
            for (const listing of await ctx.listings.findByProperty(input.propertyId)) {
                if (listing.id === input.leasedListingId) {
                    listing.apply('close');
                } else if (listing.offer.type === 'short_term_rent' && listing.status === 'published') {
                    listing.apply('suspend');
                } else {
                    continue;
                }
                await ctx.listings.save(listing);
                await ctx.events.publish(listing.pullEvents());
            }
        });

/** The property is sold: everything the previous owner offered ends. */
export const closeListingsOfSoldProperty =
    (ctx: ListingContext) =>
    (propertyId: PropertyId): Promise<void> =>
        ctx.uow.run(async () => {
            for (const listing of await ctx.listings.findByProperty(propertyId)) {
                if (listing.status === 'closed') {
                    continue;
                }
                listing.apply('close');
                await ctx.listings.save(listing);
                await ctx.events.publish(listing.pullEvents());
            }
        });
