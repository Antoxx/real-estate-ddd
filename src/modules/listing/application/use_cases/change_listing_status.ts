import type { Actor } from '../../../../shared/application/ports.ts';
import { forbidden, notFound } from '../../../../shared/kernel/errors.ts';
import type { ListingId } from '../../../../shared/kernel/ids.ts';
import type { ListingAction, ListingSnapshot } from '../../domain/listing.ts';
import { canManage } from '../access.ts';
import type { ListingContext } from '../ports.ts';

/**
 * Publishes, suspends or closes a listing. `actor` is null when another module does it
 * as a consequence of a deal: the permission was checked there.
 */
export const changeListingStatus =
    (ctx: ListingContext) =>
    (actor: Actor | null, id: ListingId, action: ListingAction): Promise<ListingSnapshot> =>
        ctx.uow.run(async () => {
            const listing = await ctx.listings.findById(id);
            if (!listing) {
                throw notFound('Listing', id);
            }
            if (actor) {
                const property = await ctx.properties.find(listing.propertyId);
                if (!property || !(await canManage(ctx, actor.accountId, property, listing.offer.type))) {
                    throw forbidden('Only the owner or an agent with a mandate manages this listing');
                }
            }
            listing.apply(action);
            await ctx.listings.save(listing);
            return listing.toSnapshot();
        });
