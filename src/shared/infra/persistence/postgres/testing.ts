import { sql } from 'kysely';
import { PostgresContext } from './database.ts';
import { migrate } from './migrator.ts';
import type { ModuleSchema } from './schema.ts';

/** Set TEST_DATABASE_URL to run the tests against PostgreSQL as well as in memory. */
export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

/** Brings the given schemas up to date and empties their tables; other modules are left alone. */
export async function resetTestDatabase(pg: PostgresContext, schemas: readonly ModuleSchema[]): Promise<void> {
    await migrate(pg.db, schemas);
    const tables = schemas.flatMap((schema) => schema.tables);
    await sql.raw(`truncate ${tables.join(', ')} restart identity`).execute(pg.db);
}

/** Connects to the test database with the given schemas up to date and their tables empty. */
export async function connectTestDatabase(schemas: readonly ModuleSchema[]): Promise<PostgresContext> {
    const pg = PostgresContext.connect(TEST_DATABASE_URL!);
    await resetTestDatabase(pg, schemas);
    return pg;
}
