import { loadConfig } from '../shared/infra/config.ts';
import { buildApp } from './composition_root.ts';
import { inMemoryPersistence, postgresPersistence } from './persistence.ts';

const config = loadConfig();
const persistence =
    config.persistence === 'postgres' ? postgresPersistence(config.databaseUrl!) : inMemoryPersistence();

const { app, booking } = buildApp({ persistence, holdTtlHour: config.holdTtlHour });
const stopHoldExpiry = booking.startHoldExpiry(config.holdSweepSec);

const server = app.listen(config.port, () => {
    console.log(`real-estate-ddd listens on :${config.port}, persistence: ${config.persistence}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
        stopHoldExpiry();
        server.close(() => void persistence.close());
    });
}
