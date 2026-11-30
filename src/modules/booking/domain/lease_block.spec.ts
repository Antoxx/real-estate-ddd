import { describe, expect, it } from 'vitest';
import { dateRange } from '../../../shared/kernel/dates.ts';
import { asId } from '../../../shared/kernel/ids.ts';
import { Calendar } from './calendar.ts';
import { blockForLease, releaseLeaseBlock, type LeaseRequest } from './lease_block.ts';

const now = new Date('2030-01-01T00:00:00Z');
const lease: LeaseRequest = {
    propertyId: asId<'Property'>('p1'),
    ref: 'deal-1',
    range: dateRange('2030-04-01', '2031-04-01'),
};
const stay = (ref: string, from: string, to: string) => ({
    ref,
    kind: 'booking' as const,
    range: dateRange(from, to),
    expiresAt: null,
});
const calendars = (): [Calendar, Calendar] => [Calendar.empty(asId('l1')), Calendar.empty(asId('l2'))];
const refs = (calendar: Calendar) => calendar.toSnapshot().entries.map((entry) => entry.ref);

describe('blocking a property for a lease', () => {
    it('blocks the term on every calendar and says so', () => {
        const [first, second] = calendars();

        const outcome = blockForLease([first, second], lease, now);

        expect(outcome).toEqual({ type: 'booking.lease_dates_blocked', propertyId: 'p1', ref: 'deal-1' });
        expect([refs(first), refs(second)]).toEqual([['deal-1'], ['deal-1']]);
    });

    it('refuses when a guest holds dates inside the term, and blocks nothing at all', () => {
        const [first, second] = calendars();
        second.reserve(stay('guest', '2030-06-01', '2030-06-05'), now);
        second.pullEvents();

        const outcome = blockForLease([first, second], lease, now);

        expect(outcome).toEqual({
            type: 'booking.lease_dates_refused',
            propertyId: 'p1',
            ref: 'deal-1',
            reason: 'dates_unavailable',
        });
        expect([refs(first), refs(second)]).toEqual([[], ['guest']]);
        expect([...first.pullEvents(), ...second.pullEvents()]).toEqual([]);
    });

    it('does not mind a stay outside the term', () => {
        const [first, second] = calendars();
        first.reserve(stay('guest', '2030-03-20', '2030-04-01'), now);

        expect(blockForLease([first, second], lease, now).type).toBe('booking.lease_dates_blocked');
    });

    it('answers a repeated request the same way without blocking twice', () => {
        const [first, second] = calendars();
        blockForLease([first, second], lease, now);
        first.pullEvents();
        second.pullEvents();

        const outcome = blockForLease([first, second], lease, now);

        expect(outcome.type).toBe('booking.lease_dates_blocked');
        expect([refs(first), refs(second)]).toEqual([['deal-1'], ['deal-1']]);
        expect([...first.pullEvents(), ...second.pullEvents()]).toEqual([]);
    });

    it('agrees when the property has no calendars to block', () => {
        expect(blockForLease([], lease, now).type).toBe('booking.lease_dates_blocked');
    });

    it('gives the term back and keeps the stays of guests', () => {
        const [first, second] = calendars();
        first.reserve(stay('guest', '2030-03-20', '2030-04-01'), now);
        blockForLease([first, second], lease, now);

        releaseLeaseBlock([first, second], lease.ref);
        releaseLeaseBlock([first, second], lease.ref);

        expect([refs(first), refs(second)]).toEqual([['guest'], []]);
    });
});
