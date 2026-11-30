import type { Actor } from '../../../../shared/application/ports.ts';
import { refusalOf } from '../../../../shared/application/payment.ts';
import { toLocalDate } from '../../../../shared/kernel/dates.ts';
import type { DealId } from '../../../../shared/kernel/ids.ts';
import type { DealSnapshot } from '../../domain/deal.ts';
import { assertParty } from '../../domain/parties.ts';
import type { DealContext } from '../ports.ts';
import { loadDealFor } from './load.ts';

/**
 * The owner's side confirms the handover. The deal starts to close and waits for the payment:
 * nobody is charged here, `deal.payment_due` asks for the money after the commit.
 */
export const closeDeal =
    (ctx: DealContext) =>
    (actor: Actor, id: DealId): Promise<DealSnapshot> =>
        ctx.uow.run(async () => {
            const { deal, party } = await loadDealFor(ctx, actor, id);
            assertParty(party, 'owner', 'close the deal');
            deal.startClosing();

            await ctx.deals.save(deal);
            await ctx.events.publish(deal.pullEvents());
            return deal.toSnapshot();
        });

/**
 * Charges the applicant the price or the deposit of a deal that is closing, and takes the answer.
 * Paid: the deal is closed. Refused: the deal is signed as before, and remembers why.
 *
 * A closed purchase changes the owner, and everything the previous owner offered ends with it.
 * The contexts that own those things do it themselves: they subscribe to `deal.closed` and run
 * in this unit of work. When one of them cannot do it right now, everything here is undone and
 * tried again; the provider, asked with the same key, takes nothing new.
 */
export const payForClosing =
    (ctx: DealContext) =>
    (input: { dealId: DealId; idempotencyKey: string }): Promise<void> =>
        ctx.uow.run(async () => {
            const deal = await ctx.deals.findById(input.dealId);
            if (deal?.status !== 'closing') {
                return;
            }
            const refusal = await refusalOf(
                ctx.payments.charge({
                    payerId: deal.applicantId,
                    amount: deal.amountDue,
                    reference: deal.id,
                    idempotencyKey: input.idempotencyKey,
                }),
            );
            if (refusal) {
                deal.failClosing(refusal);
            } else {
                deal.settleClosing(toLocalDate(ctx.clock.now()));
            }
            await ctx.deals.save(deal);
            await ctx.events.publish(deal.pullEvents());
        });
