import type { DealId } from '../../../../shared/kernel/ids.ts';
import type { Deal } from '../../domain/deal.ts';
import type { DealContext } from '../ports.ts';

/**
 * The second half of signing a lease: a saga. `signDeal` started it and committed; the booking
 * context then tried to reserve the dates in a transaction of its own and answered with an
 * event. These use cases take the answer. Nothing can be rolled back any more, so a failure is
 * not an exception but a step back that the deal itself announces.
 *
 * Every one of them may run twice for the same answer and must then change nothing.
 */

async function save(ctx: DealContext, deal: Deal): Promise<void> {
    const events = deal.pullEvents();
    if (events.length === 0) {
        return;
    }
    await ctx.deals.save(deal);
    await ctx.events.publish(events);
}

/** The dates are reserved: the lease is signed, or, if it no longer waits, the dates are given back. */
export const confirmLeaseSigning =
    (ctx: DealContext) =>
    (id: DealId): Promise<void> =>
        ctx.uow.run(async () => {
            const deal = await ctx.deals.findById(id);
            if (!deal) {
                return;
            }
            deal.confirmSigning();
            await save(ctx, deal);
        });

/** The dates were refused: the lease is back to agreed terms and remembers why. */
export const abortLeaseSigning =
    (ctx: DealContext) =>
    (id: DealId, reason: string): Promise<void> =>
        ctx.uow.run(async () => {
            const deal = await ctx.deals.findById(id);
            if (!deal) {
                return;
            }
            deal.abortSigning(reason);
            await save(ctx, deal);
        });

/**
 * Run on a timer: a lease that got no answer in time stops waiting. Without it a lost answer
 * would keep the deal `signing`, and the listing taken, forever. Returns how many were given up.
 */
export const giveUpStuckSignings = (ctx: DealContext) => async (): Promise<number> => {
    const deadline = new Date(ctx.clock.now().getTime() - ctx.leaseSigningTimeoutMin * 60_000);
    let givenUp = 0;
    for (const stuck of await ctx.deals.findWaitingSince(deadline)) {
        // One transaction per deal: a failure on one does not keep the others waiting.
        await ctx.uow.run(async () => {
            const deal = await ctx.deals.findById(stuck.id);
            if (!deal?.hasWaitedSince(deadline) || !deal.abortSigning('timeout')) {
                return;
            }
            await save(ctx, deal);
            givenUp += 1;
        });
    }
    return givenUp;
};
