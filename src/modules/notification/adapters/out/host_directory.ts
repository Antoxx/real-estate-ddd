import type { ListingFacade } from '../../../listing/index.ts';
import type { HostDirectory } from '../../application/ports.ts';

/** Adapts the listing facade to the port this context declares: the host is whoever offered the listing. */
export const hostDirectory = (listing: ListingFacade): HostDirectory => ({
    findHost: async (listingId) => (await listing.findListing(listingId))?.publishedBy ?? null,
});
