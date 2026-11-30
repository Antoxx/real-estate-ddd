import { describe, expect, it } from 'vitest';
import { localDate } from '../../../shared/kernel/dates.ts';
import { asId } from '../../../shared/kernel/ids.ts';
import { Deal } from './deal.ts';
import { applyToListing, type ListedForDeal } from './negotiation.ts';
import { assertParty, partyOf, type ListingManagement } from './parties.ts';

const RUB = (amount: number) => ({ amount, currency: 'RUB' });
const [owner, applicant, stranger] = [
    asId<'Account'>('owner'),
    asId<'Account'>('applicant'),
    asId<'Account'>('stranger'),
];
const today = localDate('2030-01-01');
/** The owner manages every listing; nobody else does. */
const management: ListingManagement = { canManage: async (_listingId, accountId) => accountId === owner };
const listing = (change: Partial<ListedForDeal> = {}): ListedForDeal => ({
    id: asId('l1'),
    propertyId: asId('p1'),
    status: 'published',
    offer: { type: 'sale', price: RUB(1000) },
    ...change,
});
const deal = () =>
    Deal.open({
        listingId: asId('l1'),
        propertyId: asId('p1'),
        applicantId: applicant,
        terms: { kind: 'purchase', price: RUB(1000) },
        today,
    });

describe('the sides of a deal', () => {
    it('are the applicant written in it and whoever manages its listing', async () => {
        expect(await partyOf(deal(), applicant, management)).toBe('applicant');
        expect(await partyOf(deal(), owner, management)).toBe('owner');
    });

    it('do not include anybody else', async () => {
        await expect(partyOf(deal(), stranger, management)).rejects.toMatchObject({ kind: 'forbidden' });
    });

    it('each have their own actions', () => {
        expect(() => assertParty('applicant', 'applicant', 'sign the deal')).not.toThrow();
        expect(() => assertParty('owner', 'applicant', 'sign the deal')).toThrow(/Only the applicant can sign/);
        expect(() => assertParty('applicant', 'owner', 'close the deal')).toThrow(/owner's side can close/);
    });
});

describe('applying to a listing', () => {
    it('opens a deal on the terms of a published listing', async () => {
        const opened = await applyToListing({ listing: listing(), applicantId: applicant, today }, management);

        expect(opened.toSnapshot()).toMatchObject({
            listingId: 'l1',
            propertyId: 'p1',
            applicantId: 'applicant',
            status: 'applied',
            terms: { kind: 'purchase', price: RUB(1000) },
        });
    });

    it('is refused for a listing that is not published', async () => {
        for (const status of ['draft', 'suspended', 'closed'] as const) {
            const refused = applyToListing({ listing: listing({ status }), applicantId: applicant, today }, management);

            await expect(refused).rejects.toMatchObject({ code: 'listing_not_open' });
        }
    });

    it("is refused for the owner's side: nobody makes a deal with themselves", async () => {
        const refused = applyToListing({ listing: listing(), applicantId: owner, today }, management);

        await expect(refused).rejects.toMatchObject({ code: 'own_listing' });
    });

    it('checks the lease against the listing: a term is required and cannot be shorter than the minimum', async () => {
        const lease = listing({
            offer: { type: 'long_term_rent', monthlyRent: RUB(100), deposit: RUB(100), minTermMonths: 6 },
        });
        const apply = (terms?: { startDate: string; months: number }) =>
            applyToListing({ listing: lease, applicantId: applicant, lease: terms, today }, management);

        await expect(apply()).rejects.toMatchObject({ code: 'lease_terms_required' });
        await expect(apply({ startDate: '2030-04-01', months: 3 })).rejects.toMatchObject({ code: 'lease_too_short' });
        await expect(apply({ startDate: '2030-04-01', months: 6 })).resolves.toBeDefined();
    });
});
