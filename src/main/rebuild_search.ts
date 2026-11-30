import { loadConfig } from '../shared/infra/config.ts';
import { silentLogger } from '../shared/infra/logging/logger.ts';
import { buildApp } from './composition_root.ts';
import { postgresPersistence } from './persistence.ts';

/**
 * Builds the search read model anew in the configured database. In-memory storage has nothing to
 * rebuild from a separate process; on a running server use POST /ops/search/rebuild instead.
 */
const { databaseUrl } = loadConfig({ ...process.env, PERSISTENCE: 'postgres' });
const persistence = postgresPersistence(databaseUrl!);
const { rebuildSearch } = buildApp({ persistence, holdTtlHour: 24, logger: silentLogger });

const { listings, busyDates } = await rebuildSearch();
await persistence.close();
console.log(`Search rebuilt: ${listings} listing(s), ${busyDates} busy date range(s)`);
