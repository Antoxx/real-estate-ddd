import type { Actor } from '../../../../shared/application/ports.ts';
import type { DealId } from '../../../../shared/kernel/ids.ts';
import type { DealSnapshot } from '../../domain/deal.ts';
import { signExclusively } from '../../domain/negotiation.ts';
import { assertParty } from '../../domain/parties.ts';
import type { DealContext } from '../ports.ts';
import { loadDealFor } from './load.ts';

/**
 * The applicant signs. From here the listing is taken: no other deal for it can be signed.
 *
 * A purchase is signed at once. A lease only starts to be signed: the deal becomes `signing` and
 * waits for the booking context to reserve the dates of its term. The answer arrives later, as
 * an event, and is handled in `lease_signing.ts`; the caller sees the outcome in the deal itself.
 */
export const signDeal =
    (ctx: DealContext) =>
    (actor: Actor, id: DealId): Promise<DealSnapshot> =>
        ctx.uow.run(async () => {
            const { deal, party } = await loadDealFor(ctx, actor, id);
            assertParty(party, 'applicant', 'sign the deal');

            signExclusively(deal, await ctx.deals.findByListing(deal.listingId), ctx.clock.now());

            await ctx.deals.save(deal);
            await ctx.events.publish(deal.pullEvents());
            return deal.toSnapshot();
        });
