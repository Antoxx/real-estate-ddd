import type { Actor } from '../../../../shared/application/ports.ts';
import { forbidden, notFound } from '../../../../shared/kernel/errors.ts';
import type { ListingId } from '../../../../shared/kernel/ids.ts';
import type { ListingAction, ListingSnapshot } from '../../domain/listing.ts';
import { canManage } from '../access.ts';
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
            if (!property || !(await canManage(ctx, actor.accountId, property, listing.offer.type))) {
                throw forbidden('Only the owner or an agent with a mandate manages this listing');
            }
            listing.apply(action);
            await ctx.listings.save(listing);
            await ctx.events.publish(listing.pullEvents());
            return listing.toSnapshot();
        });
