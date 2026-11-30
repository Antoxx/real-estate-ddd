import { sql, type Kysely } from 'kysely';

export type Migration = {
    /** Unique within its module; migrations run in the order they are listed. Never rename one. */
    name: string;
    up(db: Kysely<unknown>): Promise<void>;
};

/**
 * What a module owns in PostgreSQL: its tables and the history of how they came to be.
 * Nothing outside the module names these tables, and no migration of the module touches a table
 * of another one. That is what lets a module move to a database of its own one day.
 */
export type ModuleSchema = {
    module: string;
    tables: readonly string[];
    migrations: readonly Migration[];
};

/** The columns of a table that stores aggregates: the snapshot in `data`, the rest exists to be queried. */
export type Doc = {
    id: string;
    version: number;
    data: unknown;
};

/** DDL of a table that stores aggregates, with the extra columns it is queried by. */
export const documentTable = (name: string, columns = ''): string => `
  create table ${name} (
    id text primary key,
    version integer not null,
    data jsonb not null
    ${columns}
  )`;

/** A migration step that runs the given SQL statements in order. */
export const statements =
    (...list: string[]) =>
    async (db: Kysely<unknown>): Promise<void> => {
        for (const statement of list) {
            await sql.raw(statement).execute(db);
        }
    };
