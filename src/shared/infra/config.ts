import { z } from 'zod';
import { LOG_LEVELS, type LogLevel } from './logging/logger.ts';

const schema = z.object({
    PORT: z.coerce.number().int().positive().default(3000),
    PERSISTENCE: z.enum(['memory', 'postgres']).default('memory'),
    DATABASE_URL: z.string().optional(),
    HOLD_TTL_HOUR: z.coerce.number().positive().default(24),
    HOLD_SWEEP_SEC: z.coerce.number().positive().default(60),
    SESSION_TTL_HOUR: z.coerce.number().positive().default(168),
    PASSWORD_HASH_COST: z.coerce.number().int().min(10).max(20).default(15),
    LEASE_SIGNING_TIMEOUT_MIN: z.coerce.number().positive().default(10),
    SIGNING_SWEEP_SEC: z.coerce.number().positive().default(60),
    OUTBOX_POLL_SEC: z.coerce.number().positive().default(1),
    OUTBOX_RETENTION_HOUR: z.coerce.number().positive().default(168),
    OUTBOX_PURGE_SEC: z.coerce.number().positive().default(3600),
    OUTBOX_WATCH_SEC: z.coerce.number().positive().default(60),
    OUTBOX_LAG_ALERT_SEC: z.coerce.number().positive().default(300),
    // Only keys of test mode: this prototype must not be able to move real money.
    STRIPE_SECRET_KEY: z
        .string()
        .regex(/^(sk|rk)_test_\w+$/, 'Only a Stripe key of test mode (sk_test_… or rk_test_…) is accepted')
        .optional(),
    OPS_TOKEN: z.string().min(16).optional(),
    LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
});

export type Config = {
    port: number;
    persistence: 'memory' | 'postgres';
    databaseUrl?: string;
    holdTtlHour: number;
    holdSweepSec: number;
    sessionTtlHour: number;
    passwordHashCost: number;
    leaseSigningTimeoutMin: number;
    signingSweepSec: number;
    outboxPollSec: number;
    outboxRetentionHour: number;
    outboxPurgeSec: number;
    outboxWatchSec: number;
    outboxLagAlertSec: number;
    stripeSecretKey?: string;
    opsToken?: string;
    logLevel: LogLevel;
};

/** Reads the configuration from the environment and fails fast on a wrong value. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
    const parsed = schema.parse(env);
    if (parsed.PERSISTENCE === 'postgres' && !parsed.DATABASE_URL) {
        throw new Error('DATABASE_URL is required when PERSISTENCE=postgres');
    }
    return {
        port: parsed.PORT,
        persistence: parsed.PERSISTENCE,
        databaseUrl: parsed.DATABASE_URL,
        holdTtlHour: parsed.HOLD_TTL_HOUR,
        holdSweepSec: parsed.HOLD_SWEEP_SEC,
        sessionTtlHour: parsed.SESSION_TTL_HOUR,
        passwordHashCost: parsed.PASSWORD_HASH_COST,
        leaseSigningTimeoutMin: parsed.LEASE_SIGNING_TIMEOUT_MIN,
        signingSweepSec: parsed.SIGNING_SWEEP_SEC,
        outboxPollSec: parsed.OUTBOX_POLL_SEC,
        outboxRetentionHour: parsed.OUTBOX_RETENTION_HOUR,
        outboxPurgeSec: parsed.OUTBOX_PURGE_SEC,
        outboxWatchSec: parsed.OUTBOX_WATCH_SEC,
        outboxLagAlertSec: parsed.OUTBOX_LAG_ALERT_SEC,
        stripeSecretKey: parsed.STRIPE_SECRET_KEY,
        opsToken: parsed.OPS_TOKEN,
        logLevel: parsed.LOG_LEVEL,
    };
}
