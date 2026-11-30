import type { Actor } from '../../../../shared/application/ports.ts';
import type { DealId } from '../../../../shared/kernel/ids.ts';
import type { DealSnapshot } from '../../domain/deal.ts';
import { assertParty } from '../../domain/parties.ts';
import type { DealContext } from '../ports.ts';
import { loadDealFor } from './load.ts';

/** A deal is visible to its parties only. */
export const getDeal =
    (ctx: DealContext) =>
    async (actor: Actor, id: DealId): Promise<DealSnapshot> =>
        (await loadDealFor(ctx, actor, id)).deal.toSnapshot();

/** The owner's side accepts the application. */
export const agreeTerms =
    (ctx: DealContext) =>
    (actor: Actor, id: DealId): Promise<DealSnapshot> =>
        ctx.uow.run(async () => {
            const { deal, party } = await loadDealFor(ctx, actor, id);
            assertParty(party, 'owner', 'agree on the terms');
            deal.agreeTerms();
            await ctx.deals.save(deal);
            return deal.toSnapshot();
        });

/** Either side walks away before signing: the applicant cancels, the owner's side rejects. */
export const withdrawFromDeal =
    (ctx: DealContext) =>
    (actor: Actor, id: DealId): Promise<DealSnapshot> =>
        ctx.uow.run(async () => {
            const { deal, party } = await loadDealFor(ctx, actor, id);
            deal.withdraw(party);
            await ctx.deals.save(deal);
            return deal.toSnapshot();
        });
