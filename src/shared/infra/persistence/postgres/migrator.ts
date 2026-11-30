import { sql, type Kysely } from 'kysely';
import { adoptLegacyHistory } from './legacy_migrations.ts';
import type { ModuleSchema } from './schema.ts';

/** Any constant will do: it only has to be the same for everyone who migrates this database. */
const LOCK_KEY = 7_265_101;

/**
 * Applies the migrations of the given modules that have not been applied yet.
 *
 * The history is kept per module in `schema_migrations`, so a module can be given alone: its
 * migrations do not depend on any other module being there. Everything runs in one transaction
 * under an advisory lock: two processes that start at once do not migrate twice, and a failure
 * leaves the database as it was.
 */
export async function migrate(db: Kysely<unknown>, schemas: readonly ModuleSchema[]): Promise<void> {
    await db.transaction().execute(async (trx) => {
        await sql`select pg_advisory_xact_lock(${LOCK_KEY})`.execute(trx);
        await sql`
            create table if not exists schema_migrations (
                module text not null,
                name text not null,
                applied_at timestamptz not null default now(),
                primary key (module, name)
            )
        `.execute(trx);
        await adoptLegacyHistory(trx);

        for (const schema of schemas) {
            const { rows } = await sql<{ name: string }>`
                select name from schema_migrations where module = ${schema.module} order by applied_at, name
            `.execute(trx);
            const applied = rows.map((row) => row.name);
            const known = schema.migrations.map((migration) => migration.name);
            const unknown = applied.filter((name) => !known.includes(name));
            if (unknown.length > 0) {
                throw new Error(
                    `The database has migrations of ${schema.module} that this code does not know: ${unknown.join(', ')}`,
                );
            }
            for (const migration of schema.migrations) {
                if (applied.includes(migration.name)) {
                    continue;
                }
                await migration.up(trx);
                await sql`
                    insert into schema_migrations (module, name) values (${schema.module}, ${migration.name})
                `.execute(trx);
            }
        }
    });
}
