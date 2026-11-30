import type { ListingFacade, ListingView } from '../../../listing/index.ts';
import type { ListingCatalog } from '../../application/ports.ts';
import type { ListedForDeal } from '../../domain/negotiation.ts';

/** Anti-corruption layer: the deal context takes from a listing only what a deal needs. */
const toDealListing = (view: ListingView): ListedForDeal => ({
    id: view.id,
    propertyId: view.propertyId,
    status: view.status,
    offer: view.offer.type === 'short_term_rent' ? { type: 'short_term_rent' } : view.offer,
});

/** Adapts the listing facade to the port the deal context declares. */
export const listingCatalog = (listing: ListingFacade): ListingCatalog => ({
    find: async (listingId) => {
        const view = await listing.findListing(listingId);
        return view && toDealListing(view);
    },
    canManage: (listingId, accountId) => listing.canManage(listingId, accountId),
});
