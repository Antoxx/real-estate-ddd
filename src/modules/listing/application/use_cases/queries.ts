import { toLocalDate } from '../../../../shared/kernel/dates.ts';
import { notFound } from '../../../../shared/kernel/errors.ts';
import type { AccountId, ListingId, PropertyId } from '../../../../shared/kernel/ids.ts';
import type { ListingSnapshot } from '../../domain/listing.ts';
import { mayManage } from '../../domain/management.ts';
import type { ListingContext, ListingSearchCriteria, ListingSearchResult } from '../ports.ts';

/** Returns a listing in any status or `not_found`. */
export const getListing =
    (ctx: ListingContext) =>
    async (id: ListingId): Promise<ListingSnapshot> => {
        const listing = await ctx.listings.findById(id);
        if (!listing) {
            throw notFound('Listing', id);
        }
        return listing.toSnapshot();
    };

/** Published listings that match the criteria. Answered by the read model: no aggregate is loaded. */
export const searchListings =
    (ctx: ListingContext) =>
    (criteria: ListingSearchCriteria): Promise<ListingSearchResult> =>
        ctx.search.search(criteria);

/** Every listing of a property, closed ones included. */
export const listByProperty =
    (ctx: ListingContext) =>
    async (propertyId: PropertyId): Promise<ListingSnapshot[]> =>
        (await ctx.listings.findByProperty(propertyId)).map((listing) => listing.toSnapshot());

/** Whether the account is the owner of the listed property or an agent with a mandate for it. */
export const canManageListing =
    (ctx: ListingContext) =>
    async (id: ListingId, accountId: AccountId): Promise<boolean> => {
        const listing = await ctx.listings.findById(id);
        const property = listing && (await ctx.properties.find(listing.propertyId));
        if (!property) {
            return false;
        }
        return mayManage(
            { accountId, property, offerType: listing.offer.type, on: toLocalDate(ctx.clock.now()) },
            ctx.representation,
        );
    };
