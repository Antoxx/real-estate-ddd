import type { ListingContext } from './ports.ts';
import {
    hideFromSearch,
    markDatesBusy,
    markDatesFree,
    rebuildSearchCards,
    showInSearch,
} from './use_cases/search_index.ts';
import { changeListingStatus } from './use_cases/change_listing_status.ts';
import { createListing } from './use_cases/create_listing.ts';
import { closeListingsOfSoldProperty, withdrawLeasedProperty } from './use_cases/react_to_deal.ts';
import { canManageListing, getListing, listByProperty, searchListings } from './use_cases/queries.ts';

/** Binds every use case of the context to its ports. */
export const listingUseCases = (ctx: ListingContext) => ({
    createListing: createListing(ctx),
    changeListingStatus: changeListingStatus(ctx),
    getListing: getListing(ctx),
    searchListings: searchListings(ctx),
    listByProperty: listByProperty(ctx),
    canManageListing: canManageListing(ctx),
    withdrawLeasedProperty: withdrawLeasedProperty(ctx),
    closeListingsOfSoldProperty: closeListingsOfSoldProperty(ctx),
    showInSearch: showInSearch(ctx),
    hideFromSearch: hideFromSearch(ctx),
    markDatesBusy: markDatesBusy(ctx),
    markDatesFree: markDatesFree(ctx),
    rebuildSearchCards: rebuildSearchCards(ctx),
});
export type ListingUseCases = ReturnType<typeof listingUseCases>;
