import { describe, expect, it } from 'vitest';
import { addMonths, dateRange, localDate, nights, overlaps } from './dates.ts';

describe('dates', () => {
    it('rejects a day that does not exist', () => {
        expect(() => localDate('2030-02-31')).toThrow(/not a calendar date/);
    });

    it('counts nights of a half-open range', () => {
        expect(nights(dateRange('2030-01-10', '2030-01-15'))).toBe(5);
    });

    it('treats a departure day as free for the next arrival', () => {
        const first = dateRange('2030-01-10', '2030-01-15');
        expect(overlaps(first, dateRange('2030-01-15', '2030-01-17'))).toBe(false);
        expect(overlaps(first, dateRange('2030-01-14', '2030-01-17'))).toBe(true);
    });

    it('adds months across a year boundary', () => {
        expect(addMonths('2030-11-01', 3)).toBe('2031-02-01');
    });
});
