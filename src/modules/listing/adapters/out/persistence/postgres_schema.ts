import {
    documentTable,
    statements,
    type Doc,
    type ModuleSchema,
} from '../../../../../shared/infra/persistence/postgres/schema.ts';

export type ListingTables = {
    listing_listings: Doc & {
        property_id: string;
        offer_type: string;
        status: string;
    };
    /** A read model, not an aggregate: plain columns, no snapshot, no version. */
    listing_search: {
        id: string;
        property_id: string;
        property_kind: string;
        offer_type: string;
        price_amount: number | string;
        price_currency: string;
        country: string;
        city: string;
        street: string;
        building: string;
        min_nights: number | null;
    };
    /** Dates that are not free, one row per booking, hold or block. Part of the search read model. */
    listing_search_busy: {
        listing_id: string;
        ref: string;
        date_from: string;
        date_to: string;
    };
};

/**
 * The tables of the listing context and how they came to be.
 *
 * The two tables of the search read model are created empty. They are derived from data of other
 * contexts too, and a migration of this module does not read the tables of another one: a
 * database that already has published listings gets its read model from `npm run search:rebuild`.
 */
export const listingSchema: ModuleSchema = {
    module: 'listing',
    tables: ['listing_listings', 'listing_search', 'listing_search_busy'],
    migrations: [
        {
            name: '001_listings',
            up: statements(
                documentTable(
                    'listing_listings',
                    `, property_id text not null, property_kind text not null, offer_type text not null,
             status text not null, price_amount bigint not null`,
                ),
                // Safety net for the rule "one active listing of each offer type per property".
                `create unique index listing_one_active_per_offer
           on listing_listings (property_id, offer_type) where status <> 'closed'`,
            ),
        },
        {
            name: '002_search',
            up: statements(
                `create table listing_search (
           id text primary key,
           property_id text not null,
           property_kind text not null,
           offer_type text not null,
           price_amount bigint not null,
           price_currency text not null,
           country text not null,
           city text not null,
           street text not null,
           building text not null
         )`,
                'create index on listing_search (offer_type, property_kind, price_amount)',
                'create index on listing_search (lower(city))',
                // Search no longer reads the listings table, so its search columns go away.
                'alter table listing_listings drop column property_kind, drop column price_amount',
            ),
        },
        {
            name: '003_search_busy_dates',
            up: statements(
                `create table listing_search_busy (
           listing_id text not null,
           ref text not null,
           date_from date not null,
           date_to date not null,
           primary key (listing_id, ref)
         )`,
                'create index on listing_search_busy (listing_id, date_from, date_to)',
            ),
        },
        {
            name: '004_search_min_nights',
            up: statements(
                'alter table listing_search add column min_nights integer',
                // The cards that exist by now get the minimum from the listings of this same module.
                `update listing_search s
           set min_nights = (l.data #>> '{offer,minNights}')::integer
           from listing_listings l
           where l.id = s.id`,
            ),
        },
        {
            name: '005_search_by_currency',
            // Search filters and sorts by currency first; the amount means nothing without it.
            up: statements('create index on listing_search (price_currency, price_amount)'),
        },
    ],
};
