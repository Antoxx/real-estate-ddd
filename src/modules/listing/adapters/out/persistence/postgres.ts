import { sql } from 'kysely';
import { nights } from '../../../../../shared/kernel/dates.ts';
import { conflict } from '../../../../../shared/kernel/errors.ts';
import { isUniqueViolation, type PostgresContext } from '../../../../../shared/infra/persistence/postgres/database.ts';
import type { ListingCard, ListingRepository, ListingSearchIndex } from '../../../application/ports.ts';
import { Listing, type ListingSnapshot } from '../../../domain/listing.ts';
import type { ListingTables } from './postgres_schema.ts';

const TABLE = 'listing_listings';
const SEARCH = 'listing_search';
const BUSY = 'listing_search_busy';

type SearchRow = ListingTables['listing_search'];

/** Repositories and the search read model of the context, kept in PostgreSQL. */
export function postgresListingPersistence(pg: PostgresContext): {
    listings: ListingRepository;
    listingSearch: ListingSearchIndex;
} {
    const db = () => pg.tables<ListingTables>();
    const restore = (row: { data: unknown }) => Listing.restore(row.data as ListingSnapshot);
    return {
        listings: {
            save: async (listing) => {
                try {
                    await pg.save(TABLE, listing, listing.toSnapshot(), {
                        property_id: listing.propertyId,
                        offer_type: listing.offer.type,
                        status: listing.status,
                    });
                } catch (error) {
                    // Two listings created at once: the domain service of each saw no other, the index did.
                    if (isUniqueViolation(error, 'listing_one_active_per_offer')) {
                        throw conflict(
                            'duplicate_listing',
                            `The property already has an active ${listing.offer.type} listing`,
                        );
                    }
                    throw error;
                }
            },
            findById: async (id) => {
                const row = await db().selectFrom(TABLE).select('data').where('id', '=', id).executeTakeFirst();
                return row ? restore(row) : null;
            },
            findByProperty: async (propertyId) => {
                const rows = await db()
                    .selectFrom(TABLE)
                    .select('data')
                    .where('property_id', '=', propertyId)
                    .execute();
                return rows.map(restore);
            },
            findPublished: async () => {
                const rows = await db().selectFrom(TABLE).select('data').where('status', '=', 'published').execute();
                return rows.map(restore);
            },
        },
        listingSearch: {
            clear: async () => {
                await db().deleteFrom(BUSY).execute();
                await db().deleteFrom(SEARCH).execute();
            },
            put: async (card) => {
                const columns = {
                    property_id: card.propertyId,
                    property_kind: card.propertyKind,
                    offer_type: card.offerType,
                    price_amount: card.price.amount,
                    price_currency: card.price.currency,
                    min_nights: card.minNights,
                    ...card.address,
                };
                await db()
                    .insertInto(SEARCH)
                    .values({ id: card.id, ...columns })
                    .onConflict((conflict) => conflict.column('id').doUpdateSet(columns))
                    .execute();
            },
            remove: async (id) => {
                await db().deleteFrom(SEARCH).where('id', '=', id).execute();
            },
            markBusy: async ({ listingId, ref, range }) => {
                const dates = { date_from: range.from, date_to: range.to };
                await db()
                    .insertInto(BUSY)
                    .values({ listing_id: listingId, ref, ...dates })
                    .onConflict((conflict) => conflict.columns(['listing_id', 'ref']).doUpdateSet(dates))
                    .execute();
            },
            markFree: async (listingId, ref) => {
                await db().deleteFrom(BUSY).where('listing_id', '=', listingId).where('ref', '=', ref).execute();
            },
            search: async (criteria) => {
                let query = db().selectFrom(SEARCH);
                const { stay } = criteria;
                if (stay) {
                    // Half-open ranges: a stay may start on the day another one ends.
                    query = query
                        .where('offer_type', '=', 'short_term_rent')
                        // A listing without a minimum takes a stay of any length.
                        .where((eb) => eb.or([eb('min_nights', 'is', null), eb('min_nights', '<=', nights(stay))]))
                        .where(({ not, exists, selectFrom }) =>
                            not(
                                exists(
                                    selectFrom(BUSY)
                                        .select('ref')
                                        .whereRef('listing_id', '=', `${SEARCH}.id`)
                                        .where('date_from', '<', stay.to)
                                        .where('date_to', '>', stay.from),
                                ),
                            ),
                        );
                }
                if (criteria.offerType) {
                    query = query.where('offer_type', '=', criteria.offerType);
                }
                if (criteria.propertyKind) {
                    query = query.where('property_kind', '=', criteria.propertyKind);
                }
                const currency = criteria.maxPrice?.currency ?? criteria.currency;
                if (currency) {
                    query = query.where('price_currency', '=', currency);
                }
                if (criteria.maxPrice) {
                    query = query.where('price_amount', '<=', criteria.maxPrice.amount);
                }
                if (criteria.city) {
                    query = query.where(sql<string>`lower(city)`, '=', criteria.city.toLowerCase());
                }
                const matched = query.selectAll();
                const { after, limit } = criteria;
                // Row comparison: "later in the order" as one condition instead of three nested ones.
                const fromPlace = after
                    ? sql`where (m.price_currency collate "C", m.price_amount, m.id collate "C")
                               > (${after.currency}::text collate "C", ${after.amount}::bigint, ${after.id}::text collate "C")`
                    : sql``;
                // One statement, so the total and the page come from one snapshot of the data. The price
                // of an exact total is a pass over everything that matches, on every page.
                // One row more than asked for tells whether there is a next page.
                const { rows } = await sql<{ total: string; page: SearchRow[] }>`
                    with matched as (${matched}),
                         page as (
                             select * from matched m ${fromPlace}
                             order by m.price_currency collate "C", m.price_amount, m.id collate "C"
                             limit ${limit + 1}
                         )
                    select (select count(*) from matched) as total,
                           coalesce(
                               (select json_agg(p order by p.price_currency collate "C", p.price_amount, p.id collate "C")
                                from page p),
                               '[]'::json
                           ) as page
                `.execute(db());
                const { total, page } = rows[0]!;
                const items = page.slice(0, limit).map((row): ListingCard => ({
                    id: row.id as ListingCard['id'],
                    propertyId: row.property_id as ListingCard['propertyId'],
                    propertyKind: row.property_kind as ListingCard['propertyKind'],
                    offerType: row.offer_type as ListingCard['offerType'],
                    price: { amount: Number(row.price_amount), currency: row.price_currency },
                    address: {
                        country: row.country,
                        city: row.city,
                        street: row.street,
                        building: row.building,
                    },
                    minNights: row.min_nights,
                }));
                const last = items.at(-1);
                return {
                    items,
                    total: Number(total),
                    next:
                        last && page.length > limit
                            ? { currency: last.price.currency, amount: last.price.amount, id: last.id }
                            : null,
                };
            },
        },
    };
}
