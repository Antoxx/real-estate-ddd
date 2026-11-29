import { conflict } from '../../../shared/kernel/errors.ts';
import type { ListingId } from '../../../shared/kernel/ids.ts';
import type { OfferType } from '../../../shared/kernel/published_language.ts';
import type { Listing } from './listing.ts';

/**
 * Domain service. The rules about all the listings of one property at once. No single `Listing`
 * can check them: each one knows only itself. The caller loads the listings of the property and
 * saves the ones a function returns.
 */

/** A property has at most one listing of each offer type that is not closed. */
export function assertOfferIsUnique(listingsOfProperty: readonly Listing[], offerType: OfferType): void {
    if (listingsOfProperty.some((listing) => listing.isActive && listing.offer.type === offerType)) {
        throw conflict('duplicate_listing', `The property already has an active ${offerType} listing`);
    }
}

/**
 * A lease is signed: the leased listing is closed, and the property is no longer offered by the
 * night, so its published short-term listings are suspended. Returns the listings that changed.
 */
export function withdrawForLease(listingsOfProperty: readonly Listing[], leasedListingId: ListingId): Listing[] {
    const changed: Listing[] = [];
    for (const listing of listingsOfProperty) {
        if (listing.id === leasedListingId) {
            listing.apply('close');
        } else if (listing.offer.type === 'short_term_rent' && listing.status === 'published') {
            listing.apply('suspend');
        } else {
            continue;
        }
        changed.push(listing);
    }
    return changed;
}

/** The property is sold: everything the previous owner offered ends. Returns the listings that changed. */
export function closeForSale(listingsOfProperty: readonly Listing[]): Listing[] {
    const open = listingsOfProperty.filter((listing) => listing.isActive);
    for (const listing of open) {
        listing.apply('close');
    }
    return open;
}
