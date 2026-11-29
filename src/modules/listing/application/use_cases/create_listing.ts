import type { Actor } from '../../../../shared/application/ports.ts';
import { conflict, forbidden, notFound } from '../../../../shared/kernel/errors.ts';
import type { PropertyId } from '../../../../shared/kernel/ids.ts';
import { Listing, type ListingSnapshot } from '../../domain/listing.ts';
import type { Offer } from '../../domain/offer.ts';
import { canManage } from '../access.ts';
import type { ListingContext } from '../ports.ts';

/** Creates a draft listing for a property the actor may manage. */
export const createListing =
    (ctx: ListingContext) =>
    (actor: Actor, input: { propertyId: PropertyId; offer: Offer }): Promise<ListingSnapshot> =>
        ctx.uow.run(async () => {
            const property = await ctx.properties.find(input.propertyId);
            if (!property) {
                throw notFound('Property', input.propertyId);
            }
            if (!(await canManage(ctx, actor.accountId, property, input.offer.type))) {
                throw forbidden('Only the owner or an agent with a mandate lists this property');
            }

            // The rule spans several aggregates, so the use case checks it, not the Listing.
            const others = await ctx.listings.findByProperty(property.id);
            if (others.some((other) => other.isActive && other.offer.type === input.offer.type)) {
                throw conflict('duplicate_listing', `The property already has an active ${input.offer.type} listing`);
            }

            const listing = Listing.create({
                propertyId: property.id,
                propertyKind: property.kind,
                publishedBy: actor.accountId,
                offer: input.offer,
            });
            await ctx.listings.save(listing);
            return listing.toSnapshot();
        });
