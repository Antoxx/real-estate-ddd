import type { UnitOfWork } from '../../application/ports.ts';
import type { AggregateRoot, Snapshot } from '../../kernel/aggregate_root.ts';
import { conflict } from '../../kernel/errors.ts';

/**
 * A table of snapshots in a Map. Copies on the way in and out, so it behaves like a database:
 * a caller never shares an object with the store, and a stale version is refused.
 */
export class InMemoryStore<S extends Snapshot> {
    readonly #rows = new Map<string, S>();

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
}

/** Runs the work without a transaction: a failure in the middle is NOT rolled back. */
export const inMemoryUnitOfWork: UnitOfWork = {
    /** Calls the work directly. */
    run: (work) => work(),
};
