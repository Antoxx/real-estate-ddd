import { AsyncLocalStorage } from 'node:async_hooks';
import { Kysely, PostgresDialect, sql, type Generated, type Transaction } from 'kysely';
import pg from 'pg';
import type { UnitOfWork } from '../../../application/ports.ts';
import type { AggregateRoot, Snapshot } from '../../../kernel/aggregate_root.ts';
import { conflict } from '../../../kernel/errors.ts';

/** Every table keeps the aggregate snapshot in `data`; the other columns exist only to be queried. */
type Doc = {
    id: string;
    version: number;
    data: unknown;
};

export type Database = {
    identity_accounts: Doc & { email: string };
    agency_agencies: Doc;
    agency_mandates: Doc & { property_id: string };
    property_properties: Doc;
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
    };
    /** Dates that are not free, one row per booking, hold or block. Part of the search read model. */
    listing_search_busy: {
        listing_id: string;
        ref: string;
        date_from: string;
        date_to: string;
    };
    /** Events that wait for their asynchronous subscribers, one row per subscriber. */
    outbox_messages: {
        id: Generated<string>;
        subscriber: string;
        type: string;
        payload: unknown;
        request_id: string | null;
        status: Generated<string>;
        attempts: Generated<number>;
        next_attempt_at: Date;
        created_at: Date;
        processed_at: Date | null;
        last_error: string | null;
    };
    booking_calendars: Doc;
    booking_bookings: Doc & { listing_id: string; status: string; hold_expires_at: Date | null };
    deal_deals: Doc & { listing_id: string; status: string };
};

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
    readonly #current = new AsyncLocalStorage<Transaction<Database>>();

    readonly #root: Kysely<Database>;

    constructor(root: Kysely<Database>) {
        this.#root = root;
    }

    /** Opens a connection pool for the given connection string. */
    static connect(connectionString: string): PostgresContext {
        const pool = new pg.Pool({ connectionString });
        return new PostgresContext(new Kysely<Database>({ dialect: new PostgresDialect({ pool }) }));
    }

    get db(): Kysely<Database> {
        return this.#current.getStore() ?? this.#root;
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
        table: keyof Database,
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
