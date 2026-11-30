import { describe, expect, it } from 'vitest';
import { bookingEventHistories } from './event_versions.ts';

const cancelled = bookingEventHistories.find((item) => item.type === 'booking.cancelled');

describe('history of the booking events', () => {
    it('owes nothing for a cancellation stored before refunds existed', () => {
        const old = { type: 'booking.cancelled', bookingId: 'b1', by: 'guest' };

        expect(cancelled?.upcasts?.[1]?.(old)).toEqual({ ...old, refund: { amount: 0, currency: 'XXX' } });
    });

    it('keeps the refund of an event that was stored with one before shapes were numbered', () => {
        const stored = { type: 'booking.cancelled', bookingId: 'b1', refund: { amount: 500, currency: 'RUB' } };

        expect(cancelled?.upcasts?.[1]?.(stored)).toEqual(stored);
    });
});
