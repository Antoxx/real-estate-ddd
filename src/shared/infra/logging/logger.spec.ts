import { describe, expect, it } from 'vitest';
import { logContext } from './log_context.ts';
import { createLogger } from './logger.ts';

const clock = { now: () => new Date('2026-01-01T00:00:00.000Z') };

function setup(level: 'debug' | 'info' = 'info') {
    const lines: string[] = [];
    const logger = createLogger({ level, clock, write: (line) => lines.push(line) });
    return { logger, records: () => lines.map((line) => JSON.parse(line) as Record<string, unknown>) };
}

describe('logger', () => {
    it('writes time, level, message and fields as one JSON line', () => {
        const { logger, records } = setup();

        logger.info('Request handled', { status: 200 });

        expect(records()).toEqual([
            { time: '2026-01-01T00:00:00.000Z', level: 'info', message: 'Request handled', status: 200 },
        ]);
    });

    it('drops records below the level', () => {
        const { logger, records } = setup('info');

        logger.debug('Step');

        expect(records()).toEqual([]);
    });

    it('merges context, bound and record fields, the closest one wins', () => {
        const { logger, records } = setup();
        const bound = logger.with({ module: 'booking', count: 1 });

        logContext.run({ requestId: 'r1', module: 'http' }, () => {
            logContext.add({ accountId: 'a1' });
            bound.info('Done', { count: 2 });
        });

        expect(records()[0]).toMatchObject({ requestId: 'r1', accountId: 'a1', module: 'booking', count: 2 });
    });

    it('keeps the context across await', async () => {
        const { logger, records } = setup();

        await logContext.run({ requestId: 'r1' }, async () => {
            await Promise.resolve();
            logger.info('Done');
        });

        expect(records()[0]).toMatchObject({ requestId: 'r1' });
    });

    it('serializes an error with its stack', () => {
        const { logger, records } = setup();

        logger.error('Request failed', { error: new TypeError('boom') });

        expect(records()[0]?.error).toMatchObject({ name: 'TypeError', message: 'boom' });
        expect((records()[0]?.error as { stack: string }).stack).toContain('TypeError: boom');
    });
});
