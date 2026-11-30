import { sql, type Kysely } from 'kysely';

/**
 * Before the schema was split by module, one list of migrations covered every table and its
 * history lived in the tables of the Kysely migrator. A database from that time has all of it
 * applied under the old names. This maps each old migration to the module migrations that
 * together did the same, so that such a database is recognized as up to date, not migrated again.
 */
export type LegacyMap = Record<string, [module: string, name: string][]>;

const LEGACY: LegacyMap = {
    '001_init': [
        ['identity', '001_accounts'],
        ['property', '001_properties'],
        ['agency', '001_agencies_and_mandates'],
        ['listing', '001_listings'],
        ['booking', '001_calendars_and_bookings'],
        ['deal', '001_deals'],
    ],
    '002_listing_search': [['listing', '002_search']],
    '003_listing_search_busy': [['listing', '003_search_busy_dates']],
    '004_outbox': [['outbox', '001_messages']],
    '005_deal_one_binding_per_listing': [['deal', '002_one_binding_per_listing']],
    '006_lease_signing': [['deal', '003_lease_signing']],
    '007_lease_signing_attempt': [['deal', '004_lease_signing_attempt']],
    '008_booking_refund': [['booking', '002_refund']],
};

/**
 * Moves the history of a database migrated the old way into `schema_migrations` and drops the
 * old history tables. Does nothing for a database that never had them. Runs once: after it the
 * old tables are gone.
 */
export async function adoptLegacyHistory(db: Kysely<unknown>, legacy: LegacyMap = LEGACY): Promise<void> {
    const { rows: found } = await sql<{ exists: boolean }>`
        select to_regclass('kysely_migration') is not null as exists
    `.execute(db);
    if (!found[0]?.exists) {
        return;
    }
    const { rows } = await sql<{ name: string }>`select name from kysely_migration`.execute(db);
    for (const { name } of rows) {
        const successors = legacy[name];
        if (!successors) {
            throw new Error(`The database has a migration this code cannot place in a module: ${name}`);
        }
        for (const [module, migration] of successors) {
            await sql`
                insert into schema_migrations (module, name) values (${module}, ${migration})
                on conflict do nothing
            `.execute(db);
        }
    }
    await sql`drop table kysely_migration`.execute(db);
    await sql`drop table if exists kysely_migration_lock`.execute(db);
}
