import { loadConfig } from '../shared/infra/config.ts';
import { PostgresContext } from '../shared/infra/persistence/postgres/database.ts';
import { migrate } from '../shared/infra/persistence/postgres/migrator.ts';
import { postgresSchemas } from './persistence.ts';

const { databaseUrl } = loadConfig({ ...process.env, PERSISTENCE: 'postgres' });
const pg = PostgresContext.connect(databaseUrl!);
await migrate(pg.db, postgresSchemas);
await pg.close();
console.log('Migrations applied');
