import type { Actor } from '../../../../shared/application/ports.ts';
import { toLocalDate } from '../../../../shared/kernel/dates.ts';
import type { DealId } from '../../../../shared/kernel/ids.ts';
import type { DealSnapshot } from '../../domain/deal.ts';
import type { DealContext } from '../ports.ts';
import { assertParty, loadDealFor } from './load.ts';

/**
 * The owner's side confirms the handover; the applicant is charged the price or the deposit.
 *
 * A closed purchase changes the owner, and everything the previous owner offered ends with it:
 * every listing of the property is closed and the short-term stays ahead are cancelled.
 */
export const closeDeal =
    (ctx: DealContext) =>
    (actor: Actor, id: DealId): Promise<DealSnapshot> =>
        ctx.uow.run(async () => {
            const { deal, party } = await loadDealFor(ctx, actor, id);
            assertParty(party, 'owner', 'close the deal');
            deal.close();

            if (deal.terms.kind === 'purchase') {
                const today = toLocalDate(ctx.clock.now());
                for (const listing of await ctx.listings.listByProperty(deal.propertyId)) {
                    if (listing.status === 'closed') {
                        continue;
                    }
                    await ctx.listings.close(listing.id);
                    if (listing.offer.type === 'short_term_rent') {
                        await ctx.calendar.cancelFutureBookings(listing.id, today);
                    }
                }
                await ctx.properties.transferOwnership(deal.propertyId, deal.applicantId);
            }

            await ctx.deals.save(deal);
            await ctx.payments.charge({
                payerId: deal.applicantId,
                amount: deal.amountDue,
                reference: deal.id,
            });
            return deal.toSnapshot();
        });
