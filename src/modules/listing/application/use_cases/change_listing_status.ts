import type { Actor } from '../../../../shared/application/ports.ts';
import { toLocalDate } from '../../../../shared/kernel/dates.ts';
import { notFound } from '../../../../shared/kernel/errors.ts';
import type { ListingId } from '../../../../shared/kernel/ids.ts';
import type { ListingAction, ListingSnapshot } from '../../domain/listing.ts';
import { assertMayManage } from '../../domain/management.ts';
import type { ListingContext } from '../ports.ts';

/** The owner or an agent with a mandate publishes, suspends or closes a listing. */
export const changeListingStatus =
    (ctx: ListingContext) =>
    (actor: Actor, id: ListingId, action: ListingAction): Promise<ListingSnapshot> =>
        ctx.uow.run(async () => {
            const listing = await ctx.listings.findById(id);
            if (!listing) {
                throw notFound('Listing', id);
            }
            const property = await ctx.properties.find(listing.propertyId);
            if (!property) {
                throw notFound('Property', listing.propertyId);
            }
            await assertMayManage(
                {
                    accountId: actor.accountId,
                    property,
                    offerType: listing.offer.type,
                    on: toLocalDate(ctx.clock.now()),
                },
                ctx.representation,
            );
            listing.apply(action);
            await ctx.listings.save(listing);
            await ctx.events.publish(listing.pullEvents());
            return listing.toSnapshot();
        });
