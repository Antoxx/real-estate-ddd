import { AsyncLocalStorage } from 'node:async_hooks';
import type { UnitOfWork } from '../../application/ports.ts';
import type { AggregateRoot, Snapshot } from '../../kernel/aggregate_root.ts';
import { conflict } from '../../kernel/errors.ts';

/**
 * A table of snapshots in a Map. Copies on the way in and out, so it behaves like a database:
 * a caller never shares an object with the store, and a stale version is refused.
 */
export class InMemoryStore<S extends Snapshot> {
    #rows = new Map<string, S>();

    /** A copy of the stored snapshot, or null. */
    get(id: string): S | null {
        const row = this.#rows.get(id);
        return row ? structuredClone(row) : null;
    }

    /** Copies of the snapshots that match the predicate. */
    find(predicate: (row: S) => boolean): S[] {
        return [...this.#rows.values()].filter(predicate).map((row) => structuredClone(row));
    }

    /** Stores the snapshot under the next version; refuses a stale one. */
    save(aggregate: AggregateRoot<string>, snapshot: S): void {
        const storedVersion = this.#rows.get(snapshot.id)?.version ?? 0;
        if (storedVersion !== snapshot.version) {
            throw conflict('concurrent_modification', `${snapshot.id} was changed by another operation`);
        }
        this.#rows.set(snapshot.id, { ...structuredClone(snapshot), version: snapshot.version + 1 });
        aggregate.markSaved();
    }

    /** The current rows, to be given back to `restore`. A stored row is replaced, never changed. */
    backup(): Map<string, S> {
        return new Map(this.#rows);
    }

    /** Puts back the rows taken by `backup`. */
    restore(rows: Map<string, S>): void {
        this.#rows = rows;
    }
}

/**
 * A table of plain rows for a read model: no versions, the last write wins.
 * Copies on the way in and out like `InMemoryStore`, and takes part in the same transactions.
 */
export class InMemoryTable<R extends { id: string }> {
    #rows = new Map<string, R>();

    /** Inserts the row or replaces the one with the same id. */
    put(row: R): void {
        this.#rows.set(row.id, structuredClone(row));
    }

    /** Removes the row; a missing one is not an error. */
    remove(id: string): void {
        this.#rows.delete(id);
    }

    /** Copies of the rows that match the predicate. */
    find(predicate: (row: R) => boolean): R[] {
        return [...this.#rows.values()].filter(predicate).map((row) => structuredClone(row));
    }

    /** The current rows, to be given back to `restore`. */
    backup(): Map<string, R> {
        return new Map(this.#rows);
    }

    /** Puts back the rows taken by `backup`. */
    restore(rows: Map<string, R>): void {
        this.#rows = rows;
    }
}

type Restorable = { backup(): unknown; restore(rows: never): void };

/**
 * The stores of every module plus a unit of work over them. A failed `run` puts all the stores
 * back as they were. Transactions run one at a time, so a rollback cannot undo another one's work;
 * a save made outside of `run` while a transaction is open has no such protection.
 */
export class InMemoryDatabase implements UnitOfWork {
    readonly #stores: Restorable[] = [];

    readonly #open = new AsyncLocalStorage<true>();

    #last: Promise<unknown> = Promise.resolve();

    /** Creates a table that takes part in the transactions of this database. */
    store<S extends Snapshot>(): InMemoryStore<S> {
        const store = new InMemoryStore<S>();
        this.#stores.push(store);
        return store;
    }

    /** Creates a read-model table that takes part in the transactions of this database. */
    table<R extends { id: string }>(): InMemoryTable<R> {
        const table = new InMemoryTable<R>();
        this.#stores.push(table);
        return table;
    }

    /** Runs the work as one transaction; a nested call joins the transaction that is already open. */
    run<T>(work: () => Promise<T>): Promise<T> {
        if (this.#open.getStore()) {
            return work();
        }
        const result = this.#last.then(() => this.#open.run(true, () => this.#transaction(work)));
        this.#last = result.catch(() => undefined);
        return result;
    }

    async #transaction<T>(work: () => Promise<T>): Promise<T> {
        const backups = this.#stores.map((store) => store.backup());
        try {
            return await work();
        } catch (error) {
            this.#stores.forEach((store, index) => store.restore(backups[index] as never));
            throw error;
        }
    }
}
