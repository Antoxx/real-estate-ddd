import { describe, expect, it } from 'vitest';
import { asId } from '../../../shared/kernel/ids.ts';
import { Listing, type ListingAction } from './listing.ts';
import type { Offer } from './offer.ts';
import { assertOfferIsUnique, closeForSale, withdrawForLease } from './portfolio.ts';

const RUB = (amount: number) => ({ amount, currency: 'RUB' });
const SALE: Offer = { type: 'sale', price: RUB(1000) };
const LEASE: Offer = { type: 'long_term_rent', monthlyRent: RUB(100), deposit: RUB(100), minTermMonths: 6 };
const NIGHTLY: Offer = { type: 'short_term_rent', nightlyRate: RUB(10), minNights: 1, bookingMode: 'instant' };

function listing(offer: Offer, ...actions: ListingAction[]): Listing {
    const created = Listing.create({
        propertyId: asId<'Property'>('p1'),
        propertyKind: 'apartment',
        publishedBy: asId<'Account'>('a1'),
        offer,
    });
    actions.forEach((action) => created.apply(action));
    created.pullEvents();
    return created;
}

describe('listings of one property', () => {
    it('allows one open listing of each offer type', () => {
        const existing = [listing(SALE, 'publish'), listing(LEASE)];

        expect(() => assertOfferIsUnique(existing, 'short_term_rent')).not.toThrow();
        expect(() => assertOfferIsUnique(existing, 'sale')).toThrow(/already has an active sale/);
        expect(() => assertOfferIsUnique(existing, 'long_term_rent')).toThrow(/already has an active/);
    });

    it('does not count a closed listing against a new one', () => {
        expect(() => assertOfferIsUnique([listing(SALE, 'publish', 'close')], 'sale')).not.toThrow();
    });

    it('closes the leased listing and suspends the published short-term one', () => {
        const [leased, nightly, sale, draftNightly] = [
            listing(LEASE, 'publish'),
            listing(NIGHTLY, 'publish'),
            listing(SALE, 'publish'),
            listing(NIGHTLY),
        ];

        const changed = withdrawForLease([leased, nightly, sale, draftNightly], leased.id);

        expect(changed).toEqual([leased, nightly]);
        expect([leased.status, nightly.status, sale.status, draftNightly.status]).toEqual([
            'closed',
            'suspended',
            'published',
            'draft',
        ]);
    });

    it('closes every open listing of a sold property and skips the closed ones', () => {
        const [sale, nightly, old] = [
            listing(SALE, 'publish'),
            listing(NIGHTLY, 'publish', 'suspend'),
            listing(LEASE, 'close'),
        ];

        const changed = closeForSale([sale, nightly, old]);

        expect(changed).toEqual([sale, nightly]);
        expect([sale.status, nightly.status]).toEqual(['closed', 'closed']);
        expect(old.pullEvents()).toEqual([]);
    });
});
