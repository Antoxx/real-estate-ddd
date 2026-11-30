import { loadConfig } from '../shared/infra/config.ts';
import { createLogger } from '../shared/infra/logging/logger.ts';
import { systemClock } from '../shared/infra/system_clock.ts';
import { buildApp } from './composition_root.ts';
import { inMemoryPersistence, postgresPersistence } from './persistence.ts';

const config = loadConfig();
const persistence =
    config.persistence === 'postgres' ? postgresPersistence(config.databaseUrl!) : inMemoryPersistence();

const logger = createLogger({ level: config.logLevel, clock: systemClock });

const { app, booking, outbox } = buildApp({ persistence, holdTtlHour: config.holdTtlHour, logger });
const stopHoldExpiry = booking.startHoldExpiry(config.holdSweepSec);
const stopOutbox = outbox.start(config.outboxPollSec);

const server = app.listen(config.port, () => {
    logger.info('Server started', { port: config.port });
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
        stopHoldExpiry();
        stopOutbox();
        server.close(() => void persistence.close());
    });
}
