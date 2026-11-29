import { loadConfig } from '../shared/infra/config.ts';
import { PostgresContext } from '../shared/infra/persistence/postgres/database.ts';
import { migrateToLatest } from '../shared/infra/persistence/postgres/migrations.ts';

const { databaseUrl } = loadConfig({ ...process.env, PERSISTENCE: 'postgres' });
const pg = PostgresContext.connect(databaseUrl!);
await migrateToLatest(pg.db);
await pg.close();
console.log('Migrations applied');
