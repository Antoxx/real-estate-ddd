import { sql, type Kysely } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PostgresContext } from './database.ts';
import { adoptLegacyHistory } from './legacy_migrations.ts';
import { migrate } from './migrator.ts';
import { statements, type ModuleSchema } from './schema.ts';
import { TEST_DATABASE_URL } from './testing.ts';

/** Two made-up modules; their tables and their history are removed before every test. */
const notes = (extra: ModuleSchema['migrations'] = []): ModuleSchema => ({
    module: 'zz_notes',
    tables: ['zz_notes'],
    migrations: [
        { name: '001_notes', up: statements('create table zz_notes (id text primary key)') },
        { name: '002_title', up: statements('alter table zz_notes add column title text') },
        ...extra,
    ],
});
const tags: ModuleSchema = {
    module: 'zz_tags',
    tables: ['zz_tags'],
    migrations: [{ name: '001_tags', up: statements('create table zz_tags (id text primary key)') }],
};

describe.skipIf(!TEST_DATABASE_URL)('migrator', () => {
    let pg: PostgresContext;
    const history = async (db: Kysely<unknown> = pg.db) =>
        (
            await sql<{ module: string; name: string }>`
                select module, name from schema_migrations where module like 'zz_%' order by module, name
            `.execute(db)
        ).rows.map((row) => `${row.module}/${row.name}`);
    const hasTable = async (name: string) =>
        (await sql<{ exists: boolean }>`select to_regclass(${name}) is not null as exists`.execute(pg.db)).rows[0]
            ?.exists;

    beforeAll(() => {
        pg = PostgresContext.connect(TEST_DATABASE_URL!);
    });
    beforeEach(async () => {
        await migrate(pg.db, []);
        await sql.raw('drop table if exists zz_notes, zz_tags').execute(pg.db);
        await sql`delete from schema_migrations where module like 'zz_%'`.execute(pg.db);
    });
    afterAll(async () => {
        await sql.raw('drop table if exists zz_notes, zz_tags').execute(pg.db);
        await sql`delete from schema_migrations where module like 'zz_%'`.execute(pg.db);
        await pg.close();
    });

    it('applies the migrations of a module in order and remembers them', async () => {
        await migrate(pg.db, [notes()]);

        expect(await history()).toEqual(['zz_notes/001_notes', 'zz_notes/002_title']);
        await expect(sql`insert into zz_notes (id, title) values ('1', 'a')`.execute(pg.db)).resolves.toBeDefined();
    });

    it('applies nothing twice, and only what is new when a migration is added', async () => {
        await migrate(pg.db, [notes()]);
        await migrate(pg.db, [notes()]);

        await migrate(pg.db, [
            notes([{ name: '003_body', up: statements('alter table zz_notes add column body text') }]),
        ]);

        expect(await history()).toEqual(['zz_notes/001_notes', 'zz_notes/002_title', 'zz_notes/003_body']);
    });

    it('migrates a module alone: the others are neither needed nor touched', async () => {
        await migrate(pg.db, [tags]);

        expect(await history()).toEqual(['zz_tags/001_tags']);
        expect([await hasTable('zz_tags'), await hasTable('zz_notes')]).toEqual([true, false]);

        await migrate(pg.db, [notes()]);
        expect(await history()).toHaveLength(3);
    });

    it('keeps the histories of two modules apart even when their migrations share a name', async () => {
        const twin: ModuleSchema = { ...tags, migrations: [{ ...tags.migrations[0]!, name: '001_notes' }] };

        await migrate(pg.db, [notes(), twin]);

        expect(await history()).toEqual(['zz_notes/001_notes', 'zz_notes/002_title', 'zz_tags/001_notes']);
    });

    it('leaves the database as it was when a migration fails', async () => {
        const broken = notes([{ name: '003_broken', up: statements('alter table zz_missing add column x text') }]);

        await expect(migrate(pg.db, [tags, broken])).rejects.toThrow(/zz_missing/);

        expect(await history()).toEqual([]);
        expect([await hasTable('zz_tags'), await hasTable('zz_notes')]).toEqual([false, false]);
    });

    it('refuses a database that has a migration the code does not know', async () => {
        await migrate(pg.db, [
            notes([{ name: '003_body', up: statements('alter table zz_notes add column body text') }]),
        ]);

        await expect(migrate(pg.db, [notes()])).rejects.toThrow(/does not know: 003_body/);
    });

    describe('history of the time before modules', () => {
        const legacy = {
            '001_init': [
                ['zz_notes', '001_notes'],
                ['zz_tags', '001_tags'],
            ],
            '002_titles': [['zz_notes', '002_title']],
        } satisfies Parameters<typeof adoptLegacyHistory>[1];
        /** Runs the work in a transaction that is always rolled back, so the real history is never touched. */
        const inRolledBackTransaction = async (work: (trx: Kysely<unknown>) => Promise<void>) => {
            const rollback = new Error('rollback');
            await pg.db
                .transaction()
                .execute(async (trx) => {
                    await work(trx);
                    throw rollback;
                })
                .catch((error: unknown) => {
                    if (error !== rollback) {
                        throw error;
                    }
                });
        };
        const withOldHistory = async (trx: Kysely<unknown>, names: string[]) => {
            await sql
                .raw('create table kysely_migration (name varchar(255) primary key, timestamp varchar(255))')
                .execute(trx);
            await sql
                .raw('create table kysely_migration_lock (id varchar(255) primary key, is_locked integer)')
                .execute(trx);
            for (const name of names) {
                await sql`insert into kysely_migration (name, timestamp) values (${name}, 'then')`.execute(trx);
            }
        };

        it('is taken over: each old migration counts as the module migrations that replaced it', async () => {
            await inRolledBackTransaction(async (trx) => {
                await withOldHistory(trx, ['001_init', '002_titles']);

                await adoptLegacyHistory(trx, legacy);

                expect(await history(trx)).toEqual(['zz_notes/001_notes', 'zz_notes/002_title', 'zz_tags/001_tags']);
            });
        });

        it('is taken over as far as it went, so the rest is still to be applied', async () => {
            await inRolledBackTransaction(async (trx) => {
                await withOldHistory(trx, ['001_init']);

                await adoptLegacyHistory(trx, legacy);

                expect(await history(trx)).toEqual(['zz_notes/001_notes', 'zz_tags/001_tags']);
            });
        });

        it('is removed once taken over, so it is taken over only once', async () => {
            await inRolledBackTransaction(async (trx) => {
                await withOldHistory(trx, ['001_init']);

                await adoptLegacyHistory(trx, legacy);
                await adoptLegacyHistory(trx, legacy);

                const { rows } = await sql<{ old: boolean; lock: boolean }>`
                    select to_regclass('kysely_migration') is not null as old,
                           to_regclass('kysely_migration_lock') is not null as lock
                `.execute(trx);
                expect(rows[0]).toEqual({ old: false, lock: false });
            });
        });

        it('refuses an old migration it cannot place in a module', async () => {
            await inRolledBackTransaction(async (trx) => {
                await withOldHistory(trx, ['009_unknown']);

                await expect(adoptLegacyHistory(trx, legacy)).rejects.toThrow(/cannot place in a module: 009_unknown/);
            });
        });

        it('does nothing in a database that never had it', async () => {
            await expect(adoptLegacyHistory(pg.db, legacy)).resolves.toBeUndefined();
        });
    });
});
