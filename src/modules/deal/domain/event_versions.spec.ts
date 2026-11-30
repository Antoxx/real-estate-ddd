import { describe, expect, it } from 'vitest';
import { dealEventHistories } from './event_versions.ts';

const history = (type: string) => dealEventHistories.find((item) => item.type === type);

describe('history of the deal events', () => {
    it.each(['deal.lease_signing_started', 'deal.lease_signing_failed', 'deal.lease_dates_not_needed'])(
        'gives %s of the first shape the bare id of the deal as its reference',
        (type) => {
            const old = { type, dealId: 'd1', propertyId: 'p1' };

            expect(history(type)?.upcasts?.[1]?.(old)).toEqual({ ...old, reservationRef: 'd1' });
        },
    );

    it('keeps the reference of an event that was stored with one before shapes were numbered', () => {
        const stored = { type: 'deal.lease_signing_started', dealId: 'd1', reservationRef: 'd1:2' };

        expect(history(stored.type)?.upcasts?.[1]?.(stored)).toEqual(stored);
    });

    it('has a step for every version before the current one', () => {
        for (const { type, version, upcasts = {} } of dealEventHistories) {
            const steps = Object.keys(upcasts).map(Number).sort();

            expect(steps, type).toEqual(Array.from({ length: version - 1 }, (_, index) => index + 1));
        }
    });
});
