import { describe, expect, it } from 'vitest';
import { refundFor } from './cancellation_policy.ts';

const RUB = (amount: number) => ({ amount, currency: 'RUB' });
const paid = RUB(1000);

describe('cancellation policy', () => {
    it.each([
        [30, 1000],
        [7, 1000],
        [6, 500],
        [2, 500],
        [1, 0],
        [0, 0],
        [-3, 0],
    ])('returns to a guest who cancels %i day(s) before the arrival %i of 1000', (daysBeforeArrival, refund) => {
        expect(refundFor({ paid, by: 'guest', daysBeforeArrival })).toEqual(RUB(refund));
    });

    it.each(['host', 'property_sold'] as const)(
        'returns everything when the stay is ended by %s, however late',
        (by) => {
            expect(refundFor({ paid, by, daysBeforeArrival: 0 })).toEqual(paid);
        },
    );

    it('rounds a part down to a minor unit', () => {
        expect(refundFor({ paid: RUB(1001), by: 'guest', daysBeforeArrival: 3 })).toEqual(RUB(500));
    });

    it('returns nothing for a stay that was not paid, in its currency', () => {
        const refund = refundFor({ paid: { amount: 0, currency: 'EUR' }, by: 'host', daysBeforeArrival: 10 });

        expect(refund).toEqual({ amount: 0, currency: 'EUR' });
    });
});
