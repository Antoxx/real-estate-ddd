import { describe, expect, it } from 'vitest';
import { dateRange } from '../../../shared/kernel/dates.ts';
import { asId } from '../../../shared/kernel/ids.ts';
import { bookingPolicyFor } from './booking_policy.ts';
import { Calendar } from './calendar.ts';
import { acceptStay, cancelStay, expireStay, failStayPayment, rejectStay, reserveStay } from './stay.ts';

const now = new Date('2030-01-01T00:00:00Z');
const afterHold = new Date('2030-01-02T00:00:01Z');
const listing = { id: asId<'Listing'>('l1'), nightlyRate: { amount: 100, currency: 'RUB' }, minNights: 2 };

function setup(mode: 'instant' | 'request' = 'request') {
    const calendar = Calendar.empty(listing.id);
    const reserve = (from: string, to: string) =>
        reserveStay({
            listing,
            guestId: asId<'Account'>('guest'),
            range: dateRange(from, to),
            policy: bookingPolicyFor(mode, 24),
            calendar,
            now,
        });
    const entries = () => calendar.toSnapshot().entries;
    return { calendar, reserve, entries };
}

describe('stay', () => {
    it('holds the dates of a request under the id of its booking', () => {
        const { reserve, entries } = setup('request');

        const booking = reserve('2030-01-10', '2030-01-15');

        expect(booking.status).toBe('requested');
        expect(booking.total).toEqual({ amount: 500, currency: 'RUB' });
        expect(entries()).toEqual([
            { ref: booking.id, kind: 'hold', range: booking.range, expiresAt: '2030-01-02T00:00:00.000Z' },
        ]);
    });

    it('takes the dates of an instant stay at once, before it is paid', () => {
        const { reserve, entries } = setup('instant');

        const booking = reserve('2030-01-10', '2030-01-15');

        expect(booking.status).toBe('awaiting_payment');
        expect(entries()).toMatchObject([{ ref: booking.id, kind: 'booking', expiresAt: null }]);
    });

    it('refuses a stay over taken dates and leaves the calendar as it was', () => {
        const { reserve, entries } = setup();
        const first = reserve('2030-01-10', '2030-01-15');

        expect(() => reserve('2030-01-14', '2030-01-18')).toThrow(/not available/);
        expect(entries().map((entry) => entry.ref)).toEqual([first.id]);
    });

    it('refuses a stay that is too short or starts in the past, before touching the calendar', () => {
        const { reserve, entries } = setup();

        expect(() => reserve('2030-01-10', '2030-01-11')).toThrow(/minimal stay/);
        expect(() => reserve('2029-12-30', '2030-01-05')).toThrow(/in the past/);
        expect(entries()).toEqual([]);
    });

    it('turns the hold of a confirmed request into a booking entry', () => {
        const { calendar, reserve, entries } = setup();
        const booking = reserve('2030-01-10', '2030-01-15');

        acceptStay(booking, calendar, now);

        expect(booking.status).toBe('awaiting_payment');
        expect(entries()).toMatchObject([{ kind: 'booking', expiresAt: null }]);
    });

    it('frees the dates of a stay that could not be paid, and only once', () => {
        const { calendar, reserve, entries } = setup('instant');
        const booking = reserve('2030-01-10', '2030-01-15');
        expect(entries()).toMatchObject([{ kind: 'booking' }]);

        expect(failStayPayment(booking, calendar, 'payment_declined')).toBe(true);
        expect(failStayPayment(booking, calendar, 'payment_declined')).toBe(false);

        expect(booking.status).toBe('payment_failed');
        expect(entries()).toEqual([]);
    });

    it('leaves the dates of a paid stay alone when a late refusal arrives', () => {
        const { calendar, reserve, entries } = setup('instant');
        const booking = reserve('2030-01-10', '2030-01-15');
        booking.settlePayment();

        expect(failStayPayment(booking, calendar, 'late')).toBe(false);
        expect(entries()).toMatchObject([{ kind: 'booking' }]);
    });

    it('does not confirm a request whose hold has expired', () => {
        const { calendar, reserve } = setup();
        const booking = reserve('2030-01-10', '2030-01-15');

        expect(() => acceptStay(booking, calendar, afterHold)).toThrow(/expired/);
    });

    it('frees the dates of a rejected or cancelled stay', () => {
        const { calendar, reserve, entries } = setup();
        const rejected = reserve('2030-01-10', '2030-01-15');
        const cancelled = reserve('2030-02-10', '2030-02-15');

        rejectStay(rejected, calendar);
        cancelStay(cancelled, calendar, 'guest', '2030-01-01');

        expect([rejected.status, cancelled.status]).toEqual(['rejected', 'cancelled']);
        expect(entries()).toEqual([]);
    });

    it('expires a request only after its hold has run out, and frees the dates then', () => {
        const { calendar, reserve, entries } = setup();
        const booking = reserve('2030-01-10', '2030-01-15');

        expect(expireStay(booking, calendar, now)).toBe(false);
        expect(entries()).toHaveLength(1);

        expect(expireStay(booking, calendar, afterHold)).toBe(true);
        expect(booking.status).toBe('expired');
        expect(entries()).toEqual([]);
    });
});
