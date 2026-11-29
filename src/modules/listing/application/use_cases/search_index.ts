import type { ListingId } from '../../../../shared/kernel/ids.ts';
import { headlinePrice } from '../../domain/offer.ts';
import type { ListingContext } from '../ports.ts';

/**
 * Keeps the search read model in step with the listings. Both run as reactions to the events of
 * a listing, inside the transaction that changed it, so a search never sees a stale row.
 */

/** A published listing appears in search with the data of its property as of now. */
export const showInSearch =
    (ctx: ListingContext) =>
    async (id: ListingId): Promise<void> => {
        const listing = await ctx.listings.findById(id);
        const property = listing && (await ctx.properties.find(listing.propertyId));
        if (!listing || !property || listing.status !== 'published') {
            return;
        }
        await ctx.search.put({
            id: listing.id,
            propertyId: listing.propertyId,
            propertyKind: listing.propertyKind,
            offerType: listing.offer.type,
            price: headlinePrice(listing.offer),
            address: property.address,
        });
    };

/** A suspended or closed listing disappears from search. */
export const hideFromSearch =
    (ctx: ListingContext) =>
    (id: ListingId): Promise<void> =>
        ctx.search.remove(id);
