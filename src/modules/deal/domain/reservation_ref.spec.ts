import { describe, expect, it } from 'vitest';
import { asId } from '../../../shared/kernel/ids.ts';
import { parseReservationRef, reservationRef } from './reservation_ref.ts';

describe('reservation reference', () => {
    it('names a deal and an attempt, and reads back', () => {
        const ref = reservationRef(asId<'Deal'>('0b6f2c1e-1111-4222-8333-444455556666'), 2);

        expect(ref).toBe('0b6f2c1e-1111-4222-8333-444455556666:2');
        expect(parseReservationRef(ref)).toEqual({ dealId: '0b6f2c1e-1111-4222-8333-444455556666', attempt: 2 });
    });

    it('reads a reference without a number as attempt 0', () => {
        expect(parseReservationRef('0b6f2c1e-1111-4222-8333-444455556666')).toEqual({
            dealId: '0b6f2c1e-1111-4222-8333-444455556666',
            attempt: 0,
        });
    });
});
