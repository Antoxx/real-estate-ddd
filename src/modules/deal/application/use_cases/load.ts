import type { Actor } from '../../../../shared/application/ports.ts';
import { notFound } from '../../../../shared/kernel/errors.ts';
import type { DealId } from '../../../../shared/kernel/ids.ts';
import type { Deal } from '../../domain/deal.ts';
import { partyOf, type Party } from '../../domain/parties.ts';
import type { DealContext } from '../ports.ts';

/** Loads a deal and tells which side of it the actor is on. A stranger gets `forbidden`. */
export async function loadDealFor(ctx: DealContext, actor: Actor, id: DealId): Promise<{ deal: Deal; party: Party }> {
    const deal = await ctx.deals.findById(id);
    if (!deal) {
        throw notFound('Deal', id);
    }
    return { deal, party: await partyOf(deal, actor.accountId, ctx.listings) };
}
