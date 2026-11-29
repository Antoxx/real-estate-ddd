import type { Actor } from '../../../../shared/application/ports.ts';
import { forbidden, notFound } from '../../../../shared/kernel/errors.ts';
import type { PropertyId } from '../../../../shared/kernel/ids.ts';
import { Listing, type ListingSnapshot } from '../../domain/listing.ts';
import type { Offer } from '../../domain/offer.ts';
import { assertOfferIsUnique } from '../../domain/portfolio.ts';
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

            assertOfferIsUnique(await ctx.listings.findByProperty(property.id), input.offer.type);

            const listing = Listing.create({
                propertyId: property.id,
                propertyKind: property.kind,
                publishedBy: actor.accountId,
                offer: input.offer,
            });
            await ctx.listings.save(listing);
            return listing.toSnapshot();
        });
