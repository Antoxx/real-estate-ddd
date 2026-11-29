import type { Clock, LogFields, Logger } from '../../application/ports.ts';
import { logContext } from './log_context.ts';

export const LOG_LEVELS = ['debug', 'info', 'warning', 'error'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export type LoggerOptions = {
    level: LogLevel;
    clock: Clock;
    /** Where a finished line goes. Tests collect the lines instead of printing them. */
    write?: (line: string) => void;
};

const serializeError = (error: unknown) =>
    error instanceof Error
        ? { name: error.name, message: error.message, stack: error.stack }
        : { message: String(error) };

/**
 * Writes one JSON object per line: time, level, message, then the fields.
 * A record field wins over a bound one, a bound one wins over the log context.
 */
export function createLogger(options: LoggerOptions, bound: LogFields = {}): Logger {
    const write = options.write ?? ((line: string) => void process.stdout.write(`${line}\n`));
    const threshold = LOG_LEVELS.indexOf(options.level);

    const log = (level: LogLevel, message: string, fields: LogFields = {}) => {
        if (LOG_LEVELS.indexOf(level) < threshold) {
            return;
        }
        const merged = { ...logContext.current(), ...bound, ...fields };
        write(
            JSON.stringify({
                time: options.clock.now().toISOString(),
                level,
                message,
                ...merged,
                ...(merged.error === undefined ? {} : { error: serializeError(merged.error) }),
            }),
        );
    };

    return {
        /** Details of a calculation; off by default. */
        debug: (message, fields) => log('debug', message, fields),
        /** A completed operation. */
        info: (message, fields) => log('info', message, fields),
        /** Unexpected but survived. */
        warning: (message, fields) => log('warning', message, fields),
        /** A failure on our side. */
        error: (message, fields) => log('error', message, fields),
        /** A logger that adds the given fields to every record. */
        with: (fields) => createLogger(options, { ...bound, ...fields }),
    };
}

/** Discards a record. */
const skip = (): void => undefined;

/** Discards every record. For tests that do not look at the log. */
export const silentLogger: Logger = {
    debug: skip,
    info: skip,
    warning: skip,
    error: skip,
    /** Stays silent whatever fields are bound. */
    with: () => silentLogger,
};
