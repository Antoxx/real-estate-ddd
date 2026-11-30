import type { Actor } from '../../../../shared/application/ports.ts';
import { toLocalDate } from '../../../../shared/kernel/dates.ts';
import { notFound } from '../../../../shared/kernel/errors.ts';
import type { PropertyId } from '../../../../shared/kernel/ids.ts';
import { Listing, type ListingSnapshot } from '../../domain/listing.ts';
import { assertMayManage } from '../../domain/management.ts';
import type { Offer } from '../../domain/offer.ts';
import { assertOfferIsUnique } from '../../domain/portfolio.ts';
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
            await assertMayManage(
                {
                    accountId: actor.accountId,
                    property,
                    offerType: input.offer.type,
                    on: toLocalDate(ctx.clock.now()),
                },
                ctx.representation,
            );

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
