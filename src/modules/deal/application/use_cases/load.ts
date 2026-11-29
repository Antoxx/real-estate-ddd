import type { Actor } from '../../../../shared/application/ports.ts';
import { forbidden, notFound } from '../../../../shared/kernel/errors.ts';
import type { DealId } from '../../../../shared/kernel/ids.ts';
import type { Deal } from '../../domain/deal.ts';
import type { DealContext } from '../ports.ts';

export type Party = 'applicant' | 'owner';

/** Loads a deal and tells which side of it the actor is on. A stranger gets `forbidden`. */
export async function loadDealFor(ctx: DealContext, actor: Actor, id: DealId): Promise<{ deal: Deal; party: Party }> {
    const deal = await ctx.deals.findById(id);
    if (!deal) {
        throw notFound('Deal', id);
    }
    if (deal.applicantId === actor.accountId) {
        return { deal, party: 'applicant' };
    }
    if (await ctx.listings.canManage(deal.listingId, actor.accountId)) {
        return { deal, party: 'owner' };
    }
    throw forbidden('Only the parties of a deal have access to it');
}

/** Fails with `forbidden` when the action belongs to the other side of the deal. */
export function assertParty(actual: Party, expected: Party, action: string): void {
    if (actual !== expected) {
        throw forbidden(`Only the ${expected === 'owner' ? "owner's side" : 'applicant'} can ${action}`);
    }
}
