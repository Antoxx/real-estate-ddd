import { describe, expect, it } from 'vitest';
import { dateRange } from '../../../shared/kernel/dates.ts';
import { asId } from '../../../shared/kernel/ids.ts';
import { Calendar } from './calendar.ts';

const now = new Date('2030-01-01T00:00:00Z');
const later = new Date('2030-01-02T00:00:01Z');
const hold = (ref: string, from: string, to: string) => ({
    ref,
    kind: 'hold' as const,
    range: dateRange(from, to),
    expiresAt: '2030-01-02T00:00:00.000Z',
});

describe('Calendar', () => {
    it('refuses dates that overlap a live hold', () => {
        const calendar = Calendar.empty(asId('listing'));
        calendar.reserve(hold('a', '2030-01-10', '2030-01-15'), now);
        expect(() => calendar.reserve(hold('b', '2030-01-14', '2030-01-16'), now)).toThrow(/not available/);
    });

    it('gives the dates of an expired hold to the next guest', () => {
        const calendar = Calendar.empty(asId('listing'));
        calendar.reserve(hold('a', '2030-01-10', '2030-01-15'), now);
        calendar.reserve(hold('b', '2030-01-10', '2030-01-15'), later);
        expect(calendar.toSnapshot().entries.map((entry) => entry.ref)).toEqual(['b']);
    });

    it('keeps a confirmed booking after its hold would have expired', () => {
        const calendar = Calendar.empty(asId('listing'));
        calendar.reserve(hold('a', '2030-01-10', '2030-01-15'), now);
        calendar.confirm('a');
        expect(calendar.isFree(dateRange('2030-01-12', '2030-01-13'), later)).toBe(false);
    });

    it('frees the dates on release', () => {
        const calendar = Calendar.empty(asId('listing'));
        calendar.reserve(hold('a', '2030-01-10', '2030-01-15'), now);
        calendar.release('a');
        expect(calendar.isFree(dateRange('2030-01-10', '2030-01-15'), now)).toBe(true);
    });

    it('records the dates it takes and gives back, an expired hold included', () => {
        const calendar = Calendar.empty(asId('listing'));

        calendar.reserve(hold('a', '2030-01-10', '2030-01-15'), now);
        calendar.reserve(hold('b', '2030-01-12', '2030-01-14'), later);
        calendar.release('b');
        calendar.release('b');

        expect(calendar.pullEvents()).toEqual([
            {
                type: 'booking.dates_taken',
                listingId: 'listing',
                ref: 'a',
                range: dateRange('2030-01-10', '2030-01-15'),
            },
            { type: 'booking.dates_released', listingId: 'listing', ref: 'a' },
            {
                type: 'booking.dates_taken',
                listingId: 'listing',
                ref: 'b',
                range: dateRange('2030-01-12', '2030-01-14'),
            },
            { type: 'booking.dates_released', listingId: 'listing', ref: 'b' },
        ]);
    });

    it('restates every entry as taken without changing anything', () => {
        const calendar = Calendar.empty(asId('listing'));
        calendar.reserve(hold('a', '2030-01-10', '2030-01-15'), now);
        calendar.reserve(hold('b', '2030-02-10', '2030-02-15'), now);
        calendar.pullEvents();
        const before = calendar.toSnapshot();

        calendar.restate();

        expect(calendar.pullEvents()).toEqual([
            {
                type: 'booking.dates_taken',
                listingId: 'listing',
                ref: 'a',
                range: dateRange('2030-01-10', '2030-01-15'),
            },
            {
                type: 'booking.dates_taken',
                listingId: 'listing',
                ref: 'b',
                range: dateRange('2030-02-10', '2030-02-15'),
            },
        ]);
        expect(calendar.toSnapshot()).toEqual(before);
    });

    it('records nothing when the dates are refused', () => {
        const calendar = Calendar.empty(asId('listing'));
        calendar.reserve(hold('a', '2030-01-10', '2030-01-15'), now);
        calendar.pullEvents();

        expect(() => calendar.reserve(hold('b', '2030-01-14', '2030-01-16'), now)).toThrow();
        expect(calendar.pullEvents()).toEqual([]);
    });
});
