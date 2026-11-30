import { describe, expect, it } from 'vitest';
import { asId } from '../../../shared/kernel/ids.ts';
import { localDate } from '../../../shared/kernel/dates.ts';
import { Deal, type DealTerms } from './deal.ts';

const RUB = (amount: number) => ({ amount, currency: 'RUB' });
const LEASE: DealTerms = {
    kind: 'lease',
    monthlyRent: RUB(100),
    deposit: RUB(100),
    startDate: localDate('2030-04-01'),
    months: 12,
};

function agreedDeal(terms: DealTerms): Deal {
    const deal = Deal.open({
        listingId: asId<'Listing'>('l1'),
        propertyId: asId<'Property'>('p1'),
        applicantId: asId<'Account'>('a1'),
        terms,
        today: localDate('2030-01-01'),
    });
    deal.agreeTerms();
    return deal;
}

describe('Deal events', () => {
    it('records nothing until the deal is signed', () => {
        expect(agreedDeal(LEASE).pullEvents()).toEqual([]);
    });

    it('records the term of a signed lease', () => {
        const deal = agreedDeal(LEASE);

        deal.sign();

        expect(deal.pullEvents()).toEqual([
            {
                type: 'deal.signed',
                dealId: deal.id,
                listingId: 'l1',
                propertyId: 'p1',
                applicantId: 'a1',
                lease: { from: '2030-04-01', to: '2031-04-01' },
            },
        ]);
    });

    it('records a signed purchase without a term, and its closing with the new owner', () => {
        const deal = agreedDeal({ kind: 'purchase', price: RUB(1000) });

        deal.sign();
        deal.close(localDate('2030-02-01'));

        expect(deal.pullEvents()).toMatchObject([
            { type: 'deal.signed', lease: null },
            { type: 'deal.closed', kind: 'purchase', applicantId: 'a1', closedOn: '2030-02-01' },
        ]);
    });

    it('hands the events over once', () => {
        const deal = agreedDeal(LEASE);
        deal.sign();

        deal.pullEvents();

        expect(deal.pullEvents()).toEqual([]);
    });

    it('records nothing when the transition is refused', () => {
        const deal = agreedDeal(LEASE);
        deal.sign();
        deal.pullEvents();

        expect(() => deal.sign()).toThrow();
        expect(deal.pullEvents()).toEqual([]);
    });
});
