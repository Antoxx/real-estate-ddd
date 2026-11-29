import type { Actor } from '../../../../shared/application/ports.ts';
import type { DealId } from '../../../../shared/kernel/ids.ts';
import type { DealSnapshot } from '../../domain/deal.ts';
import { signExclusively } from '../../domain/negotiation.ts';
import type { DealContext } from '../ports.ts';
import { assertParty, loadDealFor } from './load.ts';

/**
 * The applicant signs. From here the listing is taken: no other deal for it can be signed.
 *
 * What a signed deal means for listings and for the short-term calendar is decided by those
 * contexts: they subscribe to `deal.signed`. A subscriber that fails, for example because a
 * guest already holds dates inside the lease term, fails the signing with its own error.
 */
export const signDeal =
    (ctx: DealContext) =>
    (actor: Actor, id: DealId): Promise<DealSnapshot> =>
        ctx.uow.run(async () => {
            const { deal, party } = await loadDealFor(ctx, actor, id);
            assertParty(party, 'applicant', 'sign the deal');

            signExclusively(deal, await ctx.deals.findByListing(deal.listingId));

            await ctx.deals.save(deal);
            await ctx.events.publish(deal.pullEvents());
            return deal.toSnapshot();
        });
