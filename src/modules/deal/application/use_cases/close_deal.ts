import type { Actor } from '../../../../shared/application/ports.ts';
import { toLocalDate } from '../../../../shared/kernel/dates.ts';
import type { DealId } from '../../../../shared/kernel/ids.ts';
import type { DealSnapshot } from '../../domain/deal.ts';
import { assertParty } from '../../domain/parties.ts';
import type { DealContext } from '../ports.ts';
import { loadDealFor } from './load.ts';

/**
 * The owner's side confirms the handover; the applicant is charged the price or the deposit.
 *
 * A closed purchase changes the owner, and everything the previous owner offered ends with it.
 * The contexts that own those things do it themselves: they subscribe to `deal.closed`.
 */
export const closeDeal =
    (ctx: DealContext) =>
    (actor: Actor, id: DealId): Promise<DealSnapshot> =>
        ctx.uow.run(async () => {
            const { deal, party } = await loadDealFor(ctx, actor, id);
            assertParty(party, 'owner', 'close the deal');
            deal.close(toLocalDate(ctx.clock.now()));

            await ctx.deals.save(deal);
            await ctx.events.publish(deal.pullEvents());
            await ctx.payments.charge({
                payerId: deal.applicantId,
                amount: deal.amountDue,
                reference: deal.id,
            });
            return deal.toSnapshot();
        });
