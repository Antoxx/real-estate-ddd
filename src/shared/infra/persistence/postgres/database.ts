import { AsyncLocalStorage } from 'node:async_hooks';
import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely';
import pg from 'pg';
import type { UnitOfWork } from '../../../application/ports.ts';
import type { AggregateRoot, Snapshot } from '../../../kernel/aggregate_root.ts';
import { conflict } from '../../../kernel/errors.ts';

/** Whether the error is PostgreSQL refusing a row because of the given unique index. */
export function isUniqueViolation(error: unknown, index: string): boolean {
    const { code, constraint } = error as { code?: string; constraint?: string };
    return code === '23505' && constraint === index;
}

/**
 * The connection the repositories use. Inside `run` it is the open transaction,
 * so repositories of different modules take part in one transaction without knowing it.
 */
export class PostgresContext implements UnitOfWork {
    readonly #current = new AsyncLocalStorage<Transaction<unknown>>();

    readonly #root: Kysely<unknown>;

    constructor(root: Kysely<unknown>) {
        this.#root = root;
    }

    /** Opens a connection pool for the given connection string. */
    static connect(connectionString: string): PostgresContext {
        const pool = new pg.Pool({ connectionString });
        return new PostgresContext(new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) }));
    }

    /** The current connection without any table types: for raw SQL, for migrations. */
    get db(): Kysely<unknown> {
        return this.#current.getStore() ?? this.#root;
    }

    /**
     * The current connection seen through the tables of one module. The types of the tables live
     * with the module that owns them; this context knows none of them.
     */
    tables<T>(): Kysely<T> {
        return this.db as unknown as Kysely<T>;
    }

    /** Runs the work in one transaction; a nested call joins the transaction that is already open. */
    run<T>(work: () => Promise<T>): Promise<T> {
        if (this.#current.getStore()) {
            return work();
        }
        return this.#root.transaction().execute((trx) => this.#current.run(trx, work));
    }

    /** Closes the connection pool. */
    close(): Promise<void> {
        return this.#root.destroy();
    }

    /** Inserts or updates one aggregate. Refuses a stale version. */
    async save(
        table: string,
        aggregate: AggregateRoot<string>,
        snapshot: Snapshot,
        columns: Record<string, unknown> = {},
    ): Promise<void> {
        const version = snapshot.version + 1;
        const row = {
            id: snapshot.id,
            version,
            data: sql`${JSON.stringify({ ...snapshot, version })}::jsonb`,
            ...columns,
        };
        const names = Object.keys(row);
        const updates = names
            .filter((name) => name !== 'id')
            .map((name) => sql`${sql.ref(name)} = excluded.${sql.ref(name)}`);

        const result = await sql`
      insert into ${sql.table(table)} (${sql.join(names.map((name) => sql.ref(name)))})
      values (${sql.join(Object.values(row))})
      on conflict (id) do update set ${sql.join(updates)}
      where ${sql.table(table)}.version = ${snapshot.version}
    `.execute(this.db);

        if (result.numAffectedRows !== 1n) {
            throw conflict('concurrent_modification', `${snapshot.id} was changed by another operation`);
        }
        aggregate.markSaved();
    }
}
