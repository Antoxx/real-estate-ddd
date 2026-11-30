import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { UnitOfWork } from '../../../../../shared/application/ports.ts';
import { localDate } from '../../../../../shared/kernel/dates.ts';
import { newId, type ListingId } from '../../../../../shared/kernel/ids.ts';
import { InMemoryDatabase } from '../../../../../shared/infra/persistence/in_memory.ts';
import { connectTestDatabase, TEST_DATABASE_URL } from '../../../../../shared/infra/persistence/postgres/testing.ts';
import type { DealRepository } from '../../../application/ports.ts';
import { Deal } from '../../../domain/deal.ts';
import { inMemoryDealPersistence } from './in_memory.ts';
import { postgresDealPersistence } from './postgres.ts';

type Subject = { deals: DealRepository; uow: UnitOfWork; close(): Promise<void> };

/** The same expectations for every adapter. */
function contract(name: string, create: () => Promise<Subject>, isEnabled = true) {
    describe.skipIf(!isEnabled)(`DealRepository contract: ${name}`, () => {
        let subject: Subject;
        beforeAll(async () => {
            subject = await create();
        });
        afterAll(() => subject?.close());

        const agreedDeal = async (listingId: ListingId): Promise<Deal> => {
            const deal = Deal.open({
                listingId,
                propertyId: newId(),
                applicantId: newId(),
                terms: { kind: 'purchase', price: { amount: 1000, currency: 'RUB' } },
                today: localDate('2030-01-01'),
            });
            deal.agreeTerms();
            await subject.deals.save(deal);
            return deal;
        };

        it('keeps any number of applications for one listing', async () => {
            const listingId = newId<'Listing'>();
            await agreedDeal(listingId);
            await agreedDeal(listingId);

            expect(await subject.deals.findByListing(listingId)).toHaveLength(2);
        });

        it('refuses a second signed deal for a listing, even when the domain rule was bypassed', async () => {
            const listingId = newId<'Listing'>();
            const [first, second] = [await agreedDeal(listingId), await agreedDeal(listingId)];
            // What two signings at the same moment look like to the storage: each one signed
            // without seeing the other.
            first.sign();
            second.sign();

            await subject.deals.save(first);

            await expect(subject.deals.save(second)).rejects.toMatchObject({ code: 'listing_taken' });
        });

        it('refuses the second of two signings that run in open transactions at the same time', async () => {
            const listingId = newId<'Listing'>();
            const [first, second] = [await agreedDeal(listingId), await agreedDeal(listingId)];
            first.sign();
            second.sign();
            let commitFirst = () => {};
            const firstMayCommit = new Promise<void>((resolve) => {
                commitFirst = resolve;
            });

            // The first transaction has saved its deal and has not committed yet when the second one saves.
            const firstSigning = subject.uow.run(async () => {
                await subject.deals.save(first);
                await firstMayCommit;
            });
            const secondSigning = subject.uow.run(() => subject.deals.save(second));
            const secondOutcome = secondSigning.then(
                () => 'saved',
                (error: { code?: string }) => error.code,
            );
            await new Promise((resolve) => setTimeout(resolve, 50));
            commitFirst();

            await firstSigning;
            expect(await secondOutcome).toBe('listing_taken');
            const statuses = (await subject.deals.findByListing(listingId)).map((deal) => deal.status);
            expect(statuses.sort()).toEqual(['signed', 'terms_agreed']);
        });

        it('lets the signed deal go on to closing', async () => {
            const deal = await agreedDeal(newId<'Listing'>());
            deal.sign();
            await subject.deals.save(deal);

            deal.close(localDate('2030-02-01'));
            await subject.deals.save(deal);

            expect((await subject.deals.findById(deal.id))?.status).toBe('closed');
        });

        it('does not mix up listings', async () => {
            const [first, second] = [await agreedDeal(newId<'Listing'>()), await agreedDeal(newId<'Listing'>())];
            first.sign();
            second.sign();

            await subject.deals.save(first);
            await expect(subject.deals.save(second)).resolves.toBeUndefined();
        });
    });
}

contract('in-memory', async () => {
    const db = new InMemoryDatabase();
    return { ...inMemoryDealPersistence(db), uow: db, close: async () => {} };
});

contract(
    'postgres',
    async () => {
        const pg = await connectTestDatabase();
        return { ...postgresDealPersistence(pg), uow: pg, close: () => pg.close() };
    },
    !!TEST_DATABASE_URL,
);
