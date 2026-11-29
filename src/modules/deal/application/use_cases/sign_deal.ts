import type { Actor } from '../../../../shared/application/ports.ts';
import { conflict } from '../../../../shared/kernel/errors.ts';
import type { DealId } from '../../../../shared/kernel/ids.ts';
import type { DealSnapshot } from '../../domain/deal.ts';
import type { DealContext } from '../ports.ts';
import { assertParty, loadDealFor } from './load.ts';

/**
 * The applicant signs. From here the listing is taken: no other deal for it can be signed.
 *
 * A signed lease also takes the property out of short-term rent for its term: the dates are
 * blocked in the calendar and the short-term listing is suspended. If a guest already holds
 * dates inside the term, the block fails and the lease cannot be signed.
 */
export const signDeal =
    (ctx: DealContext) =>
    (actor: Actor, id: DealId): Promise<DealSnapshot> =>
        ctx.uow.run(async () => {
            const { deal, party } = await loadDealFor(ctx, actor, id);
            assertParty(party, 'applicant', 'sign the deal');

            const rivals = await ctx.deals.findByListing(deal.listingId);
            if (rivals.some((rival) => rival.id !== deal.id && rival.isBinding)) {
                throw conflict('listing_taken', 'Another deal for this listing is already signed');
            }
            deal.sign();

            const leaseRange = deal.leaseRange;
            if (leaseRange) {
                const listings = await ctx.listings.listByProperty(deal.propertyId);
                const shortTerm = listings.filter(
                    (listing) => listing.offer.type === 'short_term_rent' && listing.status !== 'closed',
                );
                // Everything that can fail goes first: the in-memory adapter has no rollback.
                for (const listing of shortTerm) {
                    await ctx.calendar.blockDates(listing.id, leaseRange, deal.id);
                }
                for (const listing of shortTerm) {
                    if (listing.status === 'published') {
                        await ctx.listings.suspend(listing.id);
                    }
                }
                await ctx.listings.close(deal.listingId);
            }

            await ctx.deals.save(deal);
            return deal.toSnapshot();
        });
