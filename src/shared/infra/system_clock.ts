import type { Clock } from '../application/ports.ts';

/** The real time. Tests pass their own clock instead. */
export const systemClock: Clock = {
    /** The current moment. */
    now: () => new Date(),
};
