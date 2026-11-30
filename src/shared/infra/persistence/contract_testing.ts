import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { UnitOfWork } from '../../application/ports.ts';
import type { AggregateRoot, Snapshot } from '../../kernel/aggregate_root.ts';
import { InMemoryDatabase } from './in_memory.ts';
import type { PostgresContext } from './postgres/database.ts';
import type { ModuleSchema } from './postgres/schema.ts';
import { connectTestDatabase, TEST_DATABASE_URL } from './postgres/testing.ts';

export type Storage<P> = P & { uow: UnitOfWork };

/**
 * Runs the same expectations against both adapters of a module's persistence: this is what
 * "the two adapters behave the same" means. The PostgreSQL half is skipped without TEST_DATABASE_URL.
 * `body` gets a getter, not the storage itself: the storage is connected only when the tests run.
 */
export function persistenceContract<P>(
    title: string,
    adapters: {
        inMemory: (db: InMemoryDatabase) => P;
        postgres: (pg: PostgresContext) => P;
        /** What the PostgreSQL adapter needs in the database: the schema of its module, and no other. */
        schema: ModuleSchema;
    },
    body: (storage: () => Storage<P>) => void,
): void {
    const run = (name: string, connect: () => Promise<Storage<P> & { close(): Promise<void> }>, isEnabled = true) =>
        describe.skipIf(!isEnabled)(`${title}: ${name}`, () => {
            let subject: Storage<P> & { close(): Promise<void> };
            beforeAll(async () => {
                subject = await connect();
            });
            afterAll(() => subject?.close());
            body(() => subject);
        });

    run('in-memory', async () => {
        const db = new InMemoryDatabase();
        return { ...adapters.inMemory(db), uow: db, close: async () => {} };
    });
    run(
        'postgres',
        async () => {
            const pg = await connectTestDatabase([adapters.schema]);
            return { ...adapters.postgres(pg), uow: pg, close: () => pg.close() };
        },
        !!TEST_DATABASE_URL,
    );
}

type Aggregate = AggregateRoot<string> & { toSnapshot(): Snapshot };
type Repository<A extends Aggregate> = { save(aggregate: A): Promise<void>; findById(id: never): Promise<A | null> };

/**
 * What every repository of an aggregate promises, whatever the aggregate: it gives back what was
 * saved, tells a missing aggregate from a present one, refuses a stale version, and takes part
 * in the unit of work.
 */
export function itBehavesLikeARepository<A extends Aggregate>(spec: {
    repository: () => Repository<A>;
    uow: () => UnitOfWork;
    /** A new aggregate that was never saved. */
    create: () => A;
    /** Changes the aggregate through its own behaviour; omit for an aggregate that never changes. */
    change?: (aggregate: A) => void;
}): void {
    const find = (id: string) => spec.repository().findById(id as never);

    it('gives back exactly what was saved', async () => {
        const aggregate = spec.create();
        const saved = aggregate.toSnapshot();

        await spec.repository().save(aggregate);

        expect((await find(aggregate.id))?.toSnapshot()).toEqual({ ...saved, version: 1 });
    });

    it('answers null for an aggregate that was never saved', async () => {
        expect(await find(spec.create().id)).toBeNull();
    });

    it('counts versions from one and moves the saved aggregate on', async () => {
        const aggregate = spec.create();
        expect(aggregate.version).toBe(0);

        await spec.repository().save(aggregate);

        expect(aggregate.version).toBe(1);
        expect((await find(aggregate.id))?.version).toBe(1);
    });

    it('refuses to save over a version that somebody else has already replaced', async () => {
        const aggregate = spec.create();
        await spec.repository().save(aggregate);
        const [mine, theirs] = [await find(aggregate.id), await find(aggregate.id)];
        await spec.repository().save(theirs as A);

        await expect(spec.repository().save(mine as A)).rejects.toMatchObject({ code: 'concurrent_modification' });
    });

    it('forgets what was saved in a unit of work that failed', async () => {
        const aggregate = spec.create();

        const failed = spec.uow().run(async () => {
            await spec.repository().save(aggregate);
            throw new Error('boom');
        });

        await expect(failed).rejects.toThrow('boom');
        expect(await find(aggregate.id)).toBeNull();
    });

    const { change } = spec;
    if (change) {
        it('stores a change made through the behaviour of the aggregate', async () => {
            const aggregate = spec.create();
            await spec.repository().save(aggregate);
            const loaded = (await find(aggregate.id)) as A;

            change(loaded);
            const changed = loaded.toSnapshot();
            await spec.repository().save(loaded);

            expect((await find(aggregate.id))?.toSnapshot()).toEqual({ ...changed, version: 2 });
            expect(changed).not.toEqual({ ...aggregate.toSnapshot(), version: changed.version });
        });
    }
}
