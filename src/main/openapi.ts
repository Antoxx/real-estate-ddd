import { readFile, writeFile } from 'node:fs/promises';
import { silentLogger } from '../shared/infra/logging/logger.ts';
import { buildApp } from './composition_root.ts';
import { inMemoryPersistence } from './persistence.ts';

/**
 * Writes the description of the API to openapi.json, or, with --check, fails when the file in
 * the repository is not what the code would write. The document is built from the routes of a
 * real application, so it needs no database: in-memory storage is enough to list them.
 */
const FILE = new URL('../../openapi.json', import.meta.url);

const { openApi } = buildApp({
    persistence: inMemoryPersistence(),
    holdTtlHour: 24,
    logger: silentLogger,
    // The operator routes are part of the API whether a deployment enables them or not.
    opsToken: 'only-to-list-the-routes',
});
const generated = `${JSON.stringify(openApi, null, 2)}\n`;

if (process.argv.includes('--check')) {
    const committed = await readFile(FILE, 'utf8').catch(() => '');
    if (committed !== generated) {
        console.error('openapi.json is out of date. Run `npm run openapi` and commit the result.');
        process.exit(1);
    }
} else {
    await writeFile(FILE, generated);
    console.log('openapi.json written');
}
