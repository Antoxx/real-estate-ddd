import { describe, expect, it } from 'vitest';
import { localDate } from '../../../shared/kernel/dates.ts';
import { asId } from '../../../shared/kernel/ids.ts';
import { Deal } from './deal.ts';
import { signExclusively, termsFromOffer } from './negotiation.ts';

const now = new Date('2030-01-01T00:00:00Z');
const RUB = (amount: number) => ({ amount, currency: 'RUB' });
const LEASE_OFFER = { type: 'long_term_rent', monthlyRent: RUB(100), deposit: RUB(200), minTermMonths: 6 } as const;

function agreedDeal(applicant: string): Deal {
    const deal = Deal.open({
        listingId: asId<'Listing'>('l1'),
        propertyId: asId<'Property'>('p1'),
        applicantId: asId<'Account'>(applicant),
        terms: { kind: 'purchase', price: RUB(1000) },
        today: localDate('2030-01-01'),
    });
    deal.agreeTerms();
    return deal;
}

describe('terms of a deal', () => {
    it('takes the price of a sale offer', () => {
        expect(termsFromOffer({ type: 'sale', price: RUB(1000) })).toEqual({
            terms: { kind: 'purchase', price: RUB(1000) },
        });
    });

    it('takes the rent and the deposit of a lease offer and adds the requested term', () => {
        const lease = { startDate: localDate('2030-04-01'), months: 12 };

        expect(termsFromOffer(LEASE_OFFER, lease)).toEqual({
            terms: { kind: 'lease', monthlyRent: RUB(100), deposit: RUB(200), ...lease },
            minTermMonths: 6,
        });
    });

    it('refuses a lease without a term and a short-term offer', () => {
        expect(() => termsFromOffer(LEASE_OFFER)).toThrow(/start date and a term/);
        expect(() => termsFromOffer({ type: 'short_term_rent' })).toThrow(/not open/);
    });
});

describe('deals for one listing', () => {
    it('signs when no other deal is signed', () => {
        const [deal, rival] = [agreedDeal('a1'), agreedDeal('a2')];

        signExclusively(deal, [deal, rival], now);

        expect(deal.status).toBe('signed');
    });

    it('refuses the second signature and leaves the deal as it was', () => {
        const [deal, rival] = [agreedDeal('a1'), agreedDeal('a2')];
        signExclusively(rival, [deal, rival], now);

        expect(() => signExclusively(deal, [deal, rival], now)).toThrow(/already signed/);
        expect(deal.status).toBe('terms_agreed');
        expect(deal.pullEvents()).toEqual([]);
    });

    it('counts a lease that is still being signed as a rival', () => {
        const lease = Deal.open({
            listingId: asId<'Listing'>('l1'),
            propertyId: asId<'Property'>('p1'),
            applicantId: asId<'Account'>('a3'),
            terms: {
                kind: 'lease',
                monthlyRent: RUB(100),
                deposit: RUB(100),
                startDate: localDate('2030-04-01'),
                months: 12,
            },
            today: localDate('2030-01-01'),
        });
        lease.agreeTerms();
        const rival = agreedDeal('a2');
        signExclusively(lease, [lease, rival], now);

        expect(lease.status).toBe('signing');
        expect(() => signExclusively(rival, [lease, rival], now)).toThrow(/already signed/);
    });
});
