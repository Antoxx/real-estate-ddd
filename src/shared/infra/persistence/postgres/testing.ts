import { sql } from 'kysely';
import { PostgresContext } from './database.ts';
import { migrateToLatest } from './migrations.ts';

/** Set TEST_DATABASE_URL to run the tests against PostgreSQL as well as in memory. */
export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

const TABLES = [
    'identity_accounts',
    'agency_agencies',
    'agency_mandates',
    'property_properties',
    'listing_listings',
    'listing_search',
    'listing_search_busy',
    'booking_calendars',
    'booking_bookings',
    'deal_deals',
    'outbox_messages',
];

/** Brings the schema up to date and empties every table. */
export async function resetTestDatabase(pg: PostgresContext): Promise<void> {
    await migrateToLatest(pg.db);
    await sql.raw(`truncate ${TABLES.join(', ')}`).execute(pg.db);
}

/** Connects to the test database with an up-to-date schema and empty tables. */
export async function connectTestDatabase(): Promise<PostgresContext> {
    const pg = PostgresContext.connect(TEST_DATABASE_URL!);
    await resetTestDatabase(pg);
    return pg;
}
