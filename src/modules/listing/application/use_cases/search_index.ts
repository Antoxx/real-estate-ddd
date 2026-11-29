import type { ListingId } from '../../../../shared/kernel/ids.ts';
import { headlinePrice } from '../../domain/offer.ts';
import type { BusyDates, ListingContext } from '../ports.ts';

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

/** Dates taken in the booking context stop matching a search for a stay. */
export const markDatesBusy =
    (ctx: ListingContext) =>
    (dates: BusyDates): Promise<void> =>
        ctx.search.markBusy(dates);

/** Dates given back in the booking context match a search for a stay again. */
export const markDatesFree =
    (ctx: ListingContext) =>
    (listingId: ListingId, ref: string): Promise<void> =>
        ctx.search.markFree(listingId, ref);
