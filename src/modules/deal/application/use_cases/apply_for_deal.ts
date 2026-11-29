import type { Actor } from '../../../../shared/application/ports.ts';
import { toLocalDate } from '../../../../shared/kernel/dates.ts';
import { conflict, invariant } from '../../../../shared/kernel/errors.ts';
import type { ListingId } from '../../../../shared/kernel/ids.ts';
import { Deal, type DealSnapshot, type DealTerms } from '../../domain/deal.ts';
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
            const { offer } = listing ?? {};
            if (!listing || listing.status !== 'published' || !offer || offer.type === 'short_term_rent') {
                throw conflict('listing_not_open', 'The listing is not open for a purchase or a lease');
            }
            if (await ctx.listings.canManage(listing.id, actor.accountId)) {
                throw conflict('own_listing', 'The owner or their agent cannot apply to their own listing');
            }

            let terms: DealTerms;
            if (offer.type === 'sale') {
                terms = { kind: 'purchase', price: offer.price };
            } else {
                invariant(input.lease, 'lease_terms_required', 'A lease needs a start date and a term');
                terms = {
                    kind: 'lease',
                    monthlyRent: offer.monthlyRent,
                    deposit: offer.deposit,
                    ...input.lease,
                };
            }

            const deal = Deal.open({
                listingId: listing.id,
                propertyId: listing.propertyId,
                applicantId: actor.accountId,
                terms,
                minTermMonths: offer.type === 'long_term_rent' ? offer.minTermMonths : undefined,
                today: toLocalDate(ctx.clock.now()),
            });
            await ctx.deals.save(deal);
            return deal.toSnapshot();
        });
