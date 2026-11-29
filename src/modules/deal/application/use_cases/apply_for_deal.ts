import type { Actor } from '../../../../shared/application/ports.ts';
import { toLocalDate } from '../../../../shared/kernel/dates.ts';
import { conflict } from '../../../../shared/kernel/errors.ts';
import type { ListingId } from '../../../../shared/kernel/ids.ts';
import { Deal, type DealSnapshot } from '../../domain/deal.ts';
import { termsFromOffer } from '../../domain/negotiation.ts';
import type { DealContext } from '../ports.ts';

export type ApplyForDealInput = {
    listingId: ListingId;
    /** Required for a long-term rent listing. */
    lease?: { startDate: string; months: number };
};

/** A buyer or a tenant applies on the terms of the listing. */
export const applyForDeal =
    (ctx: DealContext) =>
    (actor: Actor, input: ApplyForDealInput): Promise<DealSnapshot> =>
        ctx.uow.run(async () => {
            const listing = await ctx.listings.find(input.listingId);
            if (!listing || listing.status !== 'published') {
                throw conflict('listing_not_open', 'The listing is not open for a purchase or a lease');
            }
            if (await ctx.listings.canManage(listing.id, actor.accountId)) {
                throw conflict('own_listing', 'The owner or their agent cannot apply to their own listing');
            }

            const deal = Deal.open({
                listingId: listing.id,
                propertyId: listing.propertyId,
                applicantId: actor.accountId,
                ...termsFromOffer(listing.offer, input.lease),
                today: toLocalDate(ctx.clock.now()),
            });
            await ctx.deals.save(deal);
            return deal.toSnapshot();
        });
