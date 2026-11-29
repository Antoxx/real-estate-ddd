import type { BookingFacade } from '../../../booking/index.ts';
import type { ListingFacade, ListingView } from '../../../listing/index.ts';
import type { PropertyFacade } from '../../../property/index.ts';
import type { DealListing, ListingCatalog, PropertyRegistry, ShortTermCalendar } from '../../application/ports.ts';

/** Anti-corruption layer: the deal context takes from a listing only what a deal needs. */
const toDealListing = (view: ListingView): DealListing => ({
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
    listByProperty: async (propertyId) => (await listing.listByProperty(propertyId)).map(toDealListing),
    canManage: (listingId, accountId) => listing.canManage(listingId, accountId),
    suspend: (listingId) => listing.suspend(listingId),
    close: (listingId) => listing.close(listingId),
});

/** Adapts the booking facade to the port the deal context declares. */
export const shortTermCalendar = (booking: BookingFacade): ShortTermCalendar => ({
    blockDates: (listingId, range, ref) => booking.blockDates(listingId, range, ref),
    cancelFutureBookings: (listingId, from) => booking.cancelFutureBookings(listingId, from),
});

/** Adapts the property facade to the port the deal context declares. */
export const propertyRegistry = (property: PropertyFacade): PropertyRegistry => ({
    transferOwnership: (propertyId, newOwnerId) => property.transferOwnership(propertyId, newOwnerId),
});
