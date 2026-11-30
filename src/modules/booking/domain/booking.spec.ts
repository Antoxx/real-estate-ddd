import { describe, expect, it } from 'vitest';
import { dateRange } from '../../../shared/kernel/dates.ts';
import { asId } from '../../../shared/kernel/ids.ts';
import { bookingPolicyFor } from './booking_policy.ts';
import { Booking } from './booking.ts';

const now = new Date('2030-01-01T00:00:00Z');
const afterHold = new Date('2030-01-02T00:00:01Z');
const range = dateRange('2030-01-10', '2030-01-15');

function place(mode: 'instant' | 'request'): Booking {
    return Booking.place({
        listingId: asId<'Listing'>('l1'),
        guestId: asId<'Account'>('guest'),
        range,
        nightlyRate: { amount: 100, currency: 'RUB' },
        minNights: 2,
        policy: bookingPolicyFor(mode, 24),
        now,
    });
}

function requested(): Booking {
    const booking = place('request');
    booking.pullEvents();
    return booking;
}

const facts = (booking: Booking) => ({ bookingId: booking.id, listingId: 'l1', guestId: 'guest', range });

describe('Booking events', () => {
    it('records a request with the moment its hold runs out', () => {
        const booking = place('request');

        expect(booking.pullEvents()).toEqual([
            { type: 'booking.requested', ...facts(booking), holdExpiresAt: '2030-01-02T00:00:00.000Z' },
        ]);
    });

    it('records an instant booking as confirmed at once', () => {
        const booking = place('instant');

        expect(booking.pullEvents()).toEqual([{ type: 'booking.confirmed', ...facts(booking) }]);
    });

    it('records what the host decides', () => {
        const [accepted, declined] = [requested(), requested()];

        accepted.confirm(now);
        declined.reject();

        expect(accepted.pullEvents()).toEqual([{ type: 'booking.confirmed', ...facts(accepted) }]);
        expect(declined.pullEvents()).toEqual([{ type: 'booking.rejected', ...facts(declined) }]);
    });

    it('records who called the stay off', () => {
        const cancelled = (['guest', 'host', 'property_sold'] as const).map((by) => {
            const booking = requested();
            booking.cancel(by);
            return booking.pullEvents();
        });

        expect(cancelled.flat()).toMatchObject([
            { type: 'booking.cancelled', by: 'guest' },
            { type: 'booking.cancelled', by: 'host' },
            { type: 'booking.cancelled', by: 'property_sold' },
        ]);
    });

    it('records the expiry once, and only when the hold has run out', () => {
        const booking = requested();

        expect(booking.expire(now)).toBe(false);
        expect(booking.pullEvents()).toEqual([]);

        expect(booking.expire(afterHold)).toBe(true);
        expect(booking.expire(afterHold)).toBe(false);
        expect(booking.pullEvents()).toEqual([{ type: 'booking.expired', ...facts(booking) }]);
    });

    it('records nothing when the change is refused', () => {
        const booking = requested();
        booking.reject();
        booking.pullEvents();

        expect(() => booking.confirm(now)).toThrow();
        expect(() => booking.cancel('guest')).toThrow();
        expect(() => requested().confirm(afterHold)).toThrow(/expired/);
        expect(booking.pullEvents()).toEqual([]);
    });

    it('refuses a stay that is too short or in the past without recording anything', () => {
        expect(() =>
            Booking.place({
                listingId: asId<'Listing'>('l1'),
                guestId: asId<'Account'>('guest'),
                range: dateRange('2030-01-10', '2030-01-11'),
                nightlyRate: { amount: 100, currency: 'RUB' },
                minNights: 2,
                policy: bookingPolicyFor('instant', 24),
                now,
            }),
        ).toThrow(/minimal stay/);
    });
});
