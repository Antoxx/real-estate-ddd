import type { PostgresContext } from '../../../../../shared/infra/persistence/postgres/database.ts';
import type { ListingRepository } from '../../../application/ports.ts';
import { Listing, type ListingSnapshot } from '../../../domain/listing.ts';
import { headlinePrice } from '../../../domain/offer.ts';

const TABLE = 'listing_listings';

/** Repositories of the context that keep snapshots in PostgreSQL. */
export function postgresListingPersistence(pg: PostgresContext): { listings: ListingRepository } {
    const restore = (row: { data: unknown }) => Listing.restore(row.data as ListingSnapshot);
    return {
        listings: {
            save: (listing) =>
                pg.save(TABLE, listing, listing.toSnapshot(), {
                    property_id: listing.propertyId,
                    property_kind: listing.propertyKind,
                    offer_type: listing.offer.type,
                    status: listing.status,
                    price_amount: headlinePrice(listing.offer).amount,
                }),
            findById: async (id) => {
                const row = await pg.db.selectFrom(TABLE).select('data').where('id', '=', id).executeTakeFirst();
                return row ? restore(row) : null;
            },
            findByProperty: async (propertyId) => {
                const rows = await pg.db
                    .selectFrom(TABLE)
                    .select('data')
                    .where('property_id', '=', propertyId)
                    .execute();
                return rows.map(restore);
            },
            search: async (criteria) => {
                let query = pg.db.selectFrom(TABLE).select('data').where('status', '=', 'published');
                if (criteria.offerType) {
                    query = query.where('offer_type', '=', criteria.offerType);
                }
                if (criteria.propertyKind) {
                    query = query.where('property_kind', '=', criteria.propertyKind);
                }
                if (criteria.maxPrice !== undefined) {
                    query = query.where('price_amount', '<=', criteria.maxPrice);
                }
                return (await query.execute()).map(restore);
            },
        },
    };
}
