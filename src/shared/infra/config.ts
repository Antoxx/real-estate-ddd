import { z } from 'zod';

const schema = z.object({
    PORT: z.coerce.number().int().positive().default(3000),
    PERSISTENCE: z.enum(['memory', 'postgres']).default('memory'),
    DATABASE_URL: z.string().optional(),
    HOLD_TTL_HOUR: z.coerce.number().positive().default(24),
    HOLD_SWEEP_SEC: z.coerce.number().positive().default(60),
});

export type Config = {
    port: number;
    persistence: 'memory' | 'postgres';
    databaseUrl?: string;
    holdTtlHour: number;
    holdSweepSec: number;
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
    };
}
