import { loadConfig } from '../shared/infra/config.ts';
import { stripePaymentProvider } from '../modules/payment/index.ts';
import { createLogger } from '../shared/infra/logging/logger.ts';
import { systemClock } from '../shared/infra/system_clock.ts';
import { buildApp } from './composition_root.ts';
import { inMemoryPersistence, postgresPersistence } from './persistence.ts';

const config = loadConfig();
const persistence =
    config.persistence === 'postgres' ? postgresPersistence(config.databaseUrl!) : inMemoryPersistence();

const logger = createLogger({ level: config.logLevel, clock: systemClock });

const { app, booking, deal, outbox } = buildApp({
    persistence,
    holdTtlHour: config.holdTtlHour,
    leaseSigningTimeoutMin: config.leaseSigningTimeoutMin,
    sessionTtlHour: config.sessionTtlHour,
    passwordHashCost: config.passwordHashCost,
    paymentProvider: config.stripeSecretKey ? stripePaymentProvider({ secretKey: config.stripeSecretKey }) : undefined,
    outboxRetentionHour: config.outboxRetentionHour,
    outboxLagAlertSec: config.outboxLagAlertSec,
    opsToken: config.opsToken,
    logger,
});
const stopHoldExpiry = booking.startHoldExpiry(config.holdSweepSec);
const stopSigningTimeout = deal.startSigningTimeout(config.signingSweepSec);
const stopOutbox = outbox.start(config.outboxPollSec);
const stopOutboxPurge = outbox.startPurge(config.outboxPurgeSec);
const stopOutboxWatch = outbox.startWatch(config.outboxWatchSec);

const server = app.listen(config.port, () => {
    logger.info('Server started', { port: config.port, paymentProvider: config.stripeSecretKey ? 'stripe' : 'fake' });
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
        stopHoldExpiry();
        stopSigningTimeout();
        stopOutbox();
        stopOutboxPurge();
        stopOutboxWatch();
        server.close(() => void persistence.close());
    });
}
