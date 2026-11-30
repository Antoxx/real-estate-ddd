import { describe, expect, it } from 'vitest';
import { localDate } from '../../../shared/kernel/dates.ts';
import { asId } from '../../../shared/kernel/ids.ts';
import { Deal, type DealTerms } from './deal.ts';

const RUB = (amount: number) => ({ amount, currency: 'RUB' });
const now = new Date('2030-01-01T10:00:00.000Z');
const PURCHASE: DealTerms = { kind: 'purchase', price: RUB(1000) };
const LEASE: DealTerms = {
    kind: 'lease',
    monthlyRent: RUB(100),
    deposit: RUB(100),
    startDate: localDate('2030-04-01'),
    months: 12,
};
const FACTS = { listingId: 'l1', propertyId: 'p1', applicantId: 'a1' };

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

function signingLease(): Deal {
    const deal = agreedDeal(LEASE);
    deal.sign(now);
    deal.pullEvents();
    return deal;
}

describe('Deal', () => {
    it('records nothing until the deal is signed', () => {
        expect(agreedDeal(LEASE).pullEvents()).toEqual([]);
    });

    it('signs a purchase at once', () => {
        const deal = agreedDeal(PURCHASE);

        deal.sign(now);

        expect(deal.status).toBe('signed');
        expect(deal.pullEvents()).toEqual([{ type: 'deal.signed', dealId: deal.id, ...FACTS, lease: null }]);
    });

    const closingPurchase = () => {
        const deal = agreedDeal(PURCHASE);
        deal.sign(now);
        deal.startClosing();
        deal.pullEvents();
        return deal;
    };

    it('asks for the price when the owner confirms the handover, and is not closed yet', () => {
        const deal = agreedDeal(PURCHASE);
        deal.sign(now);
        deal.pullEvents();

        deal.startClosing();

        expect(deal.status).toBe('closing');
        expect(deal.isBinding).toBe(true);
        expect(deal.pullEvents()).toEqual([
            { type: 'deal.payment_due', dealId: deal.id, ...FACTS, amount: deal.amountDue },
        ]);
        expect(() => deal.startClosing()).toThrow(/Cannot close a closing deal/);
    });

    it('is closed by the payment, once, and records the day', () => {
        const deal = closingPurchase();

        expect(deal.settleClosing(localDate('2030-02-01'))).toBe(true);
        expect(deal.settleClosing(localDate('2030-02-02'))).toBe(false);

        expect(deal.status).toBe('closed');
        expect(deal.pullEvents()).toEqual([
            { type: 'deal.closed', dealId: deal.id, ...FACTS, kind: 'purchase', closedOn: '2030-02-01' },
        ]);
    });

    it('is signed as before when the applicant cannot be charged, remembers why, and may be closed again', () => {
        const deal = closingPurchase();

        expect(deal.failClosing('payment_declined')).toBe(true);
        expect(deal.failClosing('again')).toBe(false);

        expect(deal.toSnapshot()).toMatchObject({ status: 'signed', closingFailure: 'payment_declined' });
        expect(deal.pullEvents()).toEqual([
            { type: 'deal.closing_failed', dealId: deal.id, ...FACTS, reason: 'payment_declined' },
        ]);

        deal.startClosing();
        expect(deal.toSnapshot()).toMatchObject({ status: 'closing', closingFailure: null });
    });

    it('takes the outcome of a payment only while it is closing', () => {
        const deal = agreedDeal(PURCHASE);
        deal.sign(now);
        deal.pullEvents();

        expect([deal.settleClosing(localDate('2030-02-01')), deal.failClosing('late')]).toEqual([false, false]);
        expect(deal.status).toBe('signed');
        expect(deal.pullEvents()).toEqual([]);
    });

    it('hands the events over once', () => {
        const deal = agreedDeal(PURCHASE);
        deal.sign(now);

        deal.pullEvents();

        expect(deal.pullEvents()).toEqual([]);
    });

    it('records nothing when the transition is refused', () => {
        const deal = agreedDeal(PURCHASE);
        deal.sign(now);
        deal.pullEvents();

        expect(() => deal.sign(now)).toThrow();
        expect(deal.pullEvents()).toEqual([]);
    });
});

describe('signing a lease', () => {
    it('starts to wait for the dates of its term and takes the listing meanwhile', () => {
        const deal = agreedDeal(LEASE);

        deal.sign(now);

        expect(deal.status).toBe('signing');
        expect(deal.isBinding).toBe(true);
        expect(deal.toSnapshot().signingStartedAt).toBe('2030-01-01T10:00:00.000Z');
        expect(deal.pullEvents()).toEqual([
            {
                type: 'deal.lease_signing_started',
                dealId: deal.id,
                ...FACTS,
                lease: { from: '2030-04-01', to: '2031-04-01' },
                reservationRef: `${deal.id}:1`,
            },
        ]);
    });

    it('cannot be closed or signed again while it waits', () => {
        const deal = signingLease();

        expect(() => deal.startClosing()).toThrow(/Cannot close a signing deal/);
        expect(() => deal.sign(now)).toThrow(/Cannot sign a signing deal/);
        expect(() => deal.withdraw('applicant')).toThrow();
    });

    it('becomes signed when the dates are confirmed', () => {
        const deal = signingLease();

        deal.confirmSigning(1);

        expect(deal.status).toBe('signed');
        expect(deal.toSnapshot().signingStartedAt).toBeNull();
        expect(deal.pullEvents()).toMatchObject([{ type: 'deal.signed', lease: { from: '2030-04-01' } }]);
    });

    it('ignores a repeated confirmation', () => {
        const deal = signingLease();
        deal.confirmSigning(1);
        deal.pullEvents();

        deal.confirmSigning(1);

        expect(deal.status).toBe('signed');
        expect(deal.pullEvents()).toEqual([]);
    });

    it('goes back to agreed terms when the dates are refused, and remembers why', () => {
        const deal = signingLease();

        expect(deal.abortSigning('dates_unavailable')).toBe(true);

        expect(deal.status).toBe('terms_agreed');
        expect(deal.isBinding).toBe(false);
        expect(deal.signingFailure).toBe('dates_unavailable');
        expect(deal.pullEvents()).toEqual([
            {
                type: 'deal.lease_signing_failed',
                dealId: deal.id,
                ...FACTS,
                reason: 'dates_unavailable',
                reservationRef: `${deal.id}:1`,
            },
        ]);
    });

    it('ignores a repeated refusal, and a refusal that comes after the confirmation', () => {
        const aborted = signingLease();
        aborted.abortSigning('dates_unavailable');
        aborted.pullEvents();
        const signed = signingLease();
        signed.confirmSigning(1);
        signed.pullEvents();

        expect(aborted.abortSigning('dates_unavailable')).toBe(false);
        expect(signed.abortSigning('dates_unavailable')).toBe(false);

        expect([aborted.status, signed.status]).toEqual(['terms_agreed', 'signed']);
        expect([...aborted.pullEvents(), ...signed.pullEvents()]).toEqual([]);
    });

    it('says the dates are not needed when they are confirmed after the signing was given up', () => {
        const deal = signingLease();
        deal.abortSigning('timeout');
        deal.pullEvents();

        deal.confirmSigning(1);

        expect(deal.status).toBe('terms_agreed');
        expect(deal.pullEvents()).toMatchObject([
            { type: 'deal.lease_dates_not_needed', reservationRef: `${deal.id}:1` },
        ]);
    });

    it('may be signed again after a failure, with the failure forgotten', () => {
        const deal = signingLease();
        deal.abortSigning('dates_unavailable');
        deal.pullEvents();

        deal.sign(now);

        expect(deal.status).toBe('signing');
        expect(deal.signingFailure).toBeNull();
    });

    describe('after a second attempt has started', () => {
        const secondAttempt = (): Deal => {
            const deal = signingLease();
            deal.abortSigning('timeout');
            deal.sign(now);
            deal.pullEvents();
            return deal;
        };

        it('names the new attempt', () => {
            const deal = signingLease();
            deal.abortSigning('timeout');
            deal.pullEvents();

            deal.sign(now);

            expect(deal.pullEvents()).toMatchObject([
                { type: 'deal.lease_signing_started', reservationRef: `${deal.id}:2` },
            ]);
        });

        it('does not take the confirmation of the first attempt for its own, and has its dates released', () => {
            const deal = secondAttempt();

            deal.confirmSigning(1);

            expect(deal.status).toBe('signing');
            expect(deal.pullEvents()).toMatchObject([
                { type: 'deal.lease_dates_not_needed', reservationRef: `${deal.id}:1` },
            ]);
        });

        it('ignores the refusal of the first attempt', () => {
            const deal = secondAttempt();

            expect(deal.abortSigning('dates_unavailable', 1)).toBe(false);

            expect(deal.status).toBe('signing');
            expect(deal.pullEvents()).toEqual([]);
        });

        it('is signed by its own confirmation, and still releases a late reservation of the first', () => {
            const deal = secondAttempt();

            deal.confirmSigning(2);
            deal.confirmSigning(1);

            expect(deal.status).toBe('signed');
            expect(deal.pullEvents()).toMatchObject([
                { type: 'deal.signed' },
                { type: 'deal.lease_dates_not_needed', reservationRef: `${deal.id}:1` },
            ]);
        });

        it('fails by its own refusal, under its own reference', () => {
            const deal = secondAttempt();

            expect(deal.abortSigning('dates_unavailable', 2)).toBe(true);

            expect(deal.pullEvents()).toMatchObject([
                { type: 'deal.lease_signing_failed', reservationRef: `${deal.id}:2` },
            ]);
        });
    });

    it('knows how long it has been waiting', () => {
        const deal = signingLease();

        expect(deal.hasWaitedSince(new Date('2030-01-01T09:59:59.000Z'))).toBe(false);
        expect(deal.hasWaitedSince(new Date('2030-01-01T10:00:00.000Z'))).toBe(true);
        deal.confirmSigning(1);
        expect(deal.hasWaitedSince(new Date('2031-01-01T00:00:00.000Z'))).toBe(false);
    });
});
