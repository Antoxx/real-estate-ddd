import type { ListingFacade } from '../../../listing/index.ts';
import type { ListingCatalog } from '../../application/ports.ts';

/** Anti-corruption layer: turns the listing context's view into what a booking needs. */
export const listingCatalog = (listing: ListingFacade): ListingCatalog => ({
    findBookable: async (listingId) => {
        const view = await listing.findListing(listingId);
        if (!view || view.status !== 'published' || view.offer.type !== 'short_term_rent') {
            return null;
        }
        const { nightlyRate, minNights, bookingMode } = view.offer;
        return { id: view.id, nightlyRate, minNights, bookingMode };
    },
    listShortTermByProperty: async (propertyId) =>
        (await listing.listByProperty(propertyId))
            .filter((view) => view.offer.type === 'short_term_rent')
            .map((view) => ({ id: view.id, isClosed: view.status === 'closed' })),
    canManage: (listingId, accountId) => listing.canManage(listingId, accountId),
});
