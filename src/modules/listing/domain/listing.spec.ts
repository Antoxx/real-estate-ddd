import { describe, expect, it } from 'vitest';
import { asId } from '../../../shared/kernel/ids.ts';
import { Listing } from './listing.ts';

function draft(): Listing {
    return Listing.create({
        propertyId: asId<'Property'>('p1'),
        propertyKind: 'apartment',
        publishedBy: asId<'Account'>('a1'),
        offer: { type: 'sale', price: { amount: 1000, currency: 'RUB' } },
    });
}

describe('Listing events', () => {
    it('records nothing for a draft', () => {
        expect(draft().pullEvents()).toEqual([]);
    });

    it('records every change of status as a fact', () => {
        const listing = draft();

        listing.apply('publish');
        listing.apply('suspend');
        listing.apply('publish');
        listing.apply('close');

        expect(listing.pullEvents()).toEqual(
            ['listing.published', 'listing.suspended', 'listing.published', 'listing.closed'].map((type) => ({
                type,
                listingId: listing.id,
                propertyId: 'p1',
            })),
        );
    });

    it('records nothing when the transition is refused', () => {
        const listing = draft();

        expect(() => listing.apply('suspend')).toThrow();
        expect(listing.pullEvents()).toEqual([]);
    });
});
