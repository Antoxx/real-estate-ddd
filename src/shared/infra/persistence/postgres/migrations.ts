import { sql, type Kysely } from 'kysely';
import { Migrator, type Migration } from 'kysely/migration';
import type { Database } from './database.ts';

const doc = (name: string, columns = '') => `
  create table ${name} (
    id text primary key,
    version integer not null,
    data jsonb not null
    ${columns}
  )`;

const MIGRATIONS: Record<string, Migration> = {
    '001_init': {
        async up(db: Kysely<unknown>) {
            const statements = [
                doc('identity_accounts', ', email text not null unique'),
                doc('agency_agencies'),
                doc('agency_mandates', ', property_id text not null'),
                'create index on agency_mandates (property_id)',
                doc('property_properties'),
                doc(
                    'listing_listings',
                    `, property_id text not null, property_kind text not null, offer_type text not null,
             status text not null, price_amount bigint not null`,
                ),
                // Safety net for the rule "one active listing of each offer type per property".
                `create unique index listing_one_active_per_offer
           on listing_listings (property_id, offer_type) where status <> 'closed'`,
                doc('booking_calendars'),
                doc(
                    'booking_bookings',
                    ', listing_id text not null, status text not null, hold_expires_at timestamptz',
                ),
                'create index on booking_bookings (listing_id)',
                doc('deal_deals', ', listing_id text not null'),
                'create index on deal_deals (listing_id)',
            ];
            for (const statement of statements) {
                await sql.raw(statement).execute(db);
            }
        },
    },
    '002_listing_search': {
        async up(db: Kysely<unknown>) {
            const statements = [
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
                // The read model is derived data: fill it from the listings that are already published.
                `insert into listing_search
           select l.id, l.property_id, l.property_kind, l.offer_type, l.price_amount,
                  coalesce(l.data #>> '{offer,price,currency}',
                           l.data #>> '{offer,monthlyRent,currency}',
                           l.data #>> '{offer,nightlyRate,currency}'),
                  p.data #>> '{address,country}', p.data #>> '{address,city}',
                  p.data #>> '{address,street}', p.data #>> '{address,building}'
           from listing_listings l
           join property_properties p on p.id = l.property_id
           where l.status = 'published'`,
                // Search no longer reads the listings table, so its search columns go away.
                'alter table listing_listings drop column property_kind, drop column price_amount',
            ];
            for (const statement of statements) {
                await sql.raw(statement).execute(db);
            }
        },
    },
    '003_listing_search_busy': {
        async up(db: Kysely<unknown>) {
            const statements = [
                `create table listing_search_busy (
           listing_id text not null,
           ref text not null,
           date_from date not null,
           date_to date not null,
           primary key (listing_id, ref)
         )`,
                'create index on listing_search_busy (listing_id, date_from, date_to)',
                // Derived data again: every entry of every calendar that exists by now.
                `insert into listing_search_busy
           select c.id, e ->> 'ref', (e #>> '{range,from}')::date, (e #>> '{range,to}')::date
           from booking_calendars c
           cross join lateral jsonb_array_elements(c.data -> 'entries') e`,
            ];
            for (const statement of statements) {
                await sql.raw(statement).execute(db);
            }
        },
    },
    '004_outbox': {
        async up(db: Kysely<unknown>) {
            const statements = [
                `create table outbox_messages (
           id bigserial primary key,
           subscriber text not null,
           type text not null,
           payload jsonb not null,
           request_id text,
           status text not null default 'pending',
           attempts integer not null default 0,
           next_attempt_at timestamptz not null,
           created_at timestamptz not null,
           processed_at timestamptz,
           last_error text
         )`,
                // The relay only ever looks at what is still pending.
                `create index outbox_pending on outbox_messages (id) where status = 'pending'`,
            ];
            for (const statement of statements) {
                await sql.raw(statement).execute(db);
            }
        },
    },
    '005_deal_one_binding_per_listing': {
        async up(db: Kysely<unknown>) {
            const statements = [
                'alter table deal_deals add column status text',
                `update deal_deals set status = data ->> 'status'`,
                'alter table deal_deals alter column status set not null',
                // Safety net for the rule "a listing is taken by one deal": two signings at the same
                // moment both see no rival, and only the database can tell them apart.
                `create unique index deal_one_binding_per_listing
           on deal_deals (listing_id) where status in ('signed', 'closed')`,
            ];
            for (const statement of statements) {
                await sql.raw(statement).execute(db);
            }
        },
    },
    '006_lease_signing': {
        async up(db: Kysely<unknown>) {
            const statements = [
                // The new fields of the deal snapshot, for the deals that exist by now.
                `update deal_deals
           set data = data || '{"signingStartedAt": null, "signingFailure": null}'::jsonb`,
                // A lease takes the listing as soon as its signing starts.
                'drop index deal_one_binding_per_listing',
                `create unique index deal_one_binding_per_listing
           on deal_deals (listing_id) where status in ('signing', 'signed', 'closed')`,
            ];
            for (const statement of statements) {
                await sql.raw(statement).execute(db);
            }
        },
    },
    '007_lease_signing_attempt': {
        async up(db: Kysely<unknown>) {
            // Attempts are numbered from now on. What was reserved before carries the bare id of
            // the deal as its reference, which reads as attempt 0.
            await sql.raw(`update deal_deals set data = data || '{"signingAttempt": 0}'::jsonb`).execute(db);
        },
    },
    '008_booking_refund': {
        async up(db: Kysely<unknown>) {
            // The new field of the booking snapshot. Stays cancelled before refunds existed keep
            // null: nothing was decided for them, and nothing is paid back by this migration.
            await sql.raw(`update booking_bookings set data = data || '{"refund": null}'::jsonb`).execute(db);
        },
    },
};

/** Applies the migrations that have not been applied yet. */
export async function migrateToLatest(db: Kysely<Database>): Promise<void> {
    const migrator = new Migrator({ db, provider: { getMigrations: async () => MIGRATIONS } });
    const { error } = await migrator.migrateToLatest();
    if (error) {
        throw error;
    }
}
