import { describe, expect, it } from 'vitest';
import {
    itBehavesLikeARepository,
    persistenceContract,
} from '../../../../../shared/infra/persistence/contract_testing.ts';
import { dateRange } from '../../../../../shared/kernel/dates.ts';
import { newId, type ListingId, type PropertyId } from '../../../../../shared/kernel/ids.ts';
import type { ListingCard, ListingSearchCriteria } from '../../../application/ports.ts';
import { Listing } from '../../../domain/listing.ts';
import type { Offer } from '../../../domain/offer.ts';
import { inMemoryListingPersistence } from './in_memory.ts';
import { listingSchema } from './postgres_schema.ts';
import { postgresListingPersistence } from './postgres.ts';

const RUB = (amount: number) => ({ amount, currency: 'RUB' });
const SALE: Offer = { type: 'sale', price: RUB(1000) };
const NIGHTLY: Offer = { type: 'short_term_rent', nightlyRate: RUB(10), minNights: 1, bookingMode: 'instant' };
const listing = (propertyId: PropertyId = newId(), offer: Offer = SALE) =>
    Listing.create({ propertyId, propertyKind: 'apartment', publishedBy: newId(), offer });

persistenceContract(
    'Listing persistence contract',
    { inMemory: inMemoryListingPersistence, postgres: postgresListingPersistence, schema: listingSchema },
    (storage) => {
        describe('ListingRepository', () => {
            itBehavesLikeARepository({
                repository: () => storage().listings,
                uow: () => storage().uow,
                create: listing,
                change: (saved) => saved.apply('publish'),
            });

            it('finds every listing of a property, whatever its status, and none of another property', async () => {
                const propertyId = newId<'Property'>();
                const [sale, nightly, foreign] = [listing(propertyId), listing(propertyId, NIGHTLY), listing()];
                nightly.apply('close');
                for (const saved of [sale, nightly, foreign]) {
                    await storage().listings.save(saved);
                }

                const found = await storage().listings.findByProperty(propertyId);

                expect(found.map((item) => item.id).sort()).toEqual([sale.id, nightly.id].sort());
            });

            it('finds the published listings and no drafts, suspended or closed ones', async () => {
                const [draft, published, suspended, closed] = [listing(), listing(), listing(), listing()];
                published.apply('publish');
                suspended.apply('publish');
                suspended.apply('suspend');
                closed.apply('close');
                for (const saved of [draft, published, suspended, closed]) {
                    await storage().listings.save(saved);
                }

                const found = (await storage().listings.findPublished()).map((item) => item.id);

                expect(found).toContain(published.id);
                for (const hidden of [draft, suspended, closed]) {
                    expect(found).not.toContain(hidden.id);
                }
            });

            it('refuses a second open listing of the same offer type for a property, even when nobody checked first', async () => {
                const propertyId = newId<'Property'>();
                await storage().listings.save(listing(propertyId));

                await expect(storage().listings.save(listing(propertyId))).rejects.toMatchObject({
                    code: 'duplicate_listing',
                });
                await expect(storage().listings.save(listing(propertyId, NIGHTLY))).resolves.toBeUndefined();
            });

            it('lets a property be listed again once its listing of that type is closed', async () => {
                const propertyId = newId<'Property'>();
                const first = listing(propertyId);
                await storage().listings.save(first);
                first.apply('close');
                await storage().listings.save(first);

                await expect(storage().listings.save(listing(propertyId))).resolves.toBeUndefined();
            });
        });

        describe('ListingSearchIndex', () => {
            const index = () => storage().listingSearch;
            /** A city of its own keeps the cards of one test apart from every other test. */
            const cardsIn =
                (city: string) =>
                (
                    price: number,
                    offerType: ListingCard['offerType'] = 'sale',
                    id: ListingId = newId(),
                ): ListingCard => ({
                    id,
                    propertyId: newId(),
                    propertyKind: 'apartment',
                    offerType,
                    price: RUB(price),
                    address: { country: 'RU', city, street: 'Tverskaya', building: '1' },
                    minNights: offerType === 'short_term_rent' ? 1 : null,
                });
            const search = async (city: string, criteria: Partial<ListingSearchCriteria> = {}) =>
                index().search({ city, limit: 20, ...criteria });
            const prices = async (city: string, criteria: Partial<ListingSearchCriteria> = {}) =>
                (await search(city, criteria)).items.map((card) => card.price.amount);

            it('gives a card back as it was put, with the price as a number', async () => {
                const city = newId();
                const card = cardsIn(city)(1500);
                await index().put(card);

                expect((await search(city)).items).toEqual([card]);
            });

            it('replaces a card put under the same id, and forgets a removed one', async () => {
                const city = newId();
                const card = cardsIn(city)(100);
                await index().put(card);
                await index().put({ ...card, price: RUB(300) });
                expect(await prices(city)).toEqual([300]);

                await index().remove(card.id);
                await index().remove(card.id);

                expect(await search(city)).toEqual({ items: [], total: 0, next: null });
            });

            it('orders by price, then by id, and pages without losing the total', async () => {
                const city = newId();
                const card = cardsIn(city);
                const sameA = card(200, 'sale', 'a-id' as ListingId);
                const sameB = card(200, 'sale', 'b-id' as ListingId);
                for (const put of [card(300), sameB, card(100), sameA]) {
                    await index().put(put);
                }

                const all = await search(city);
                expect(all.items.map((item) => item.price.amount)).toEqual([100, 200, 200, 300]);
                expect(all.items.slice(1, 3).map((item) => item.id)).toEqual(['a-id', 'b-id']);
                // Page by page: each page says where the next one starts, the last one says there is none.
                const first = await search(city, { limit: 3 });
                expect(first.items.map((item) => item.price.amount)).toEqual([100, 200, 200]);
                expect(first).toMatchObject({ total: 4, next: { currency: 'RUB', amount: 200, id: 'b-id' } });
                const second = await search(city, { limit: 3, after: first.next! });
                expect(second.items.map((item) => item.price.amount)).toEqual([300]);
                expect(second).toMatchObject({ total: 4, next: null });
                // The place between two listings of one price is told apart by id.
                const afterA = { currency: 'RUB', amount: 200, id: 'a-id' as ListingId };
                expect((await search(city, { after: afterA })).items.map((item) => item.id).slice(0, 1)).toEqual([
                    'b-id',
                ]);
                // A page that ends exactly at the end has no next one.
                expect((await search(city, { limit: 4 })).next).toBeNull();
                await index().remove('a-id' as ListingId);
                await index().remove('b-id' as ListingId);
            });

            it('does not repeat or skip a listing when the results change between two pages', async () => {
                const city = newId();
                const card = cardsIn(city);
                const cards = [card(100), card(200), card(300), card(400)];
                for (const put of cards) {
                    await index().put(put);
                }
                const first = await search(city, { limit: 2 });
                expect(first.items.map((item) => item.price.amount)).toEqual([100, 200]);

                // Between the pages: a listing from the first page goes away, a cheaper one appears.
                // With an offset the second page would now start one listing too late or too early.
                await index().remove(cards[0]!.id);
                await index().put(card(50));
                await index().put(card(250));

                const second = await search(city, { limit: 2, after: first.next! });
                expect(second.items.map((item) => item.price.amount)).toEqual([250, 300]);
                const third = await search(city, { limit: 2, after: second.next! });
                expect(third.items.map((item) => item.price.amount)).toEqual([400]);
                expect(third.next).toBeNull();
            });

            it('pages across currencies, and counts the total whatever the page', async () => {
                const city = newId();
                const card = cardsIn(city);
                const in_ = (currency: string, amount: number) => ({ ...card(amount), price: { amount, currency } });
                for (const put of [in_('USD', 10), in_('EUR', 500), in_('RUB', 300), in_('EUR', 900)]) {
                    await index().put(put);
                }
                const seen: string[] = [];
                let after: Awaited<ReturnType<typeof search>>['next'] | undefined;
                do {
                    const page = await search(city, { limit: 1, after: after ?? undefined });
                    expect(page.total).toBe(4);
                    seen.push(...page.items.map((item) => `${item.price.amount} ${item.price.currency}`));
                    after = page.next;
                } while (after);

                expect(seen).toEqual(['500 EUR', '900 EUR', '300 RUB', '10 USD']);
            });

            it('answers an empty page past the end, with the total still counted', async () => {
                const city = newId();
                await index().put(cardsIn(city)(100));

                const past = await search(city, { after: { currency: 'ZZZ', amount: 0, id: 'x' as ListingId } });

                expect(past).toEqual({ items: [], total: 1, next: null });
            });

            it('filters by offer type, kind of property, top price and city, ignoring the case of the city', async () => {
                const city = `City-${newId()}`;
                const card = cardsIn(city);
                await index().put(card(100, 'sale'));
                await index().put(card(200, 'short_term_rent'));
                await index().put({ ...card(300, 'sale'), propertyKind: 'house' });

                expect(await prices(city, { offerType: 'sale' })).toEqual([100, 300]);
                expect(await prices(city, { propertyKind: 'house' })).toEqual([300]);
                expect(await prices(city, { maxPrice: RUB(200) })).toEqual([100, 200]);
                expect(await prices(city.toUpperCase())).toEqual([100, 200, 300]);
                expect(await prices(`${city}x`)).toEqual([]);
            });

            it('compares prices within a currency only', async () => {
                const city = newId();
                const card = cardsIn(city);
                const in_ = (currency: string, amount: number) => ({ ...card(amount), price: { amount, currency } });
                for (const put of [in_('USD', 70), in_('RUB', 500), in_('EUR', 90), in_('RUB', 300), in_('USD', 20)]) {
                    await index().put(put);
                }
                const found = async (criteria: Partial<ListingSearchCriteria> = {}) =>
                    (await search(city, criteria)).items.map((item) => `${item.price.amount} ${item.price.currency}`);

                // Without a currency the listings are grouped by it: 70 USD is not "cheaper" than 300 RUB.
                expect(await found()).toEqual(['90 EUR', '300 RUB', '500 RUB', '20 USD', '70 USD']);
                expect(await found({ currency: 'RUB' })).toEqual(['300 RUB', '500 RUB']);
                expect(await found({ currency: 'GBP' })).toEqual([]);
                // A cap is money: 100 USD leaves out the roubles however few they are.
                expect(await found({ maxPrice: { amount: 100, currency: 'USD' } })).toEqual(['20 USD', '70 USD']);
                expect(await found({ maxPrice: RUB(300) })).toEqual(['300 RUB']);
                expect((await search(city, { maxPrice: RUB(300) })).total).toBe(1);
            });

            it('with a stay, returns short-term listings whose busy dates do not overlap it', async () => {
                const city = newId();
                const card = cardsIn(city);
                const [busy, free, sale] = [card(100, 'short_term_rent'), card(200, 'short_term_rent'), card(50)];
                for (const put of [busy, free, sale]) {
                    await index().put(put);
                }
                await index().markBusy({
                    listingId: busy.id,
                    ref: 'stay',
                    range: dateRange('2030-03-10', '2030-03-15'),
                });
                const on = (from: string, to: string) => prices(city, { stay: dateRange(from, to) });

                expect(await on('2030-03-12', '2030-03-14')).toEqual([200]);
                expect(await on('2030-03-14', '2030-03-20')).toEqual([200]);
                // Half-open ranges: the day a stay ends and the day before it starts are free.
                expect(await on('2030-03-15', '2030-03-18')).toEqual([100, 200]);
                expect(await on('2030-03-05', '2030-03-10')).toEqual([100, 200]);
                expect(await prices(city)).toEqual([50, 100, 200]);
            });

            it('with a stay, leaves out the listings whose shortest stay is longer than it', async () => {
                const city = newId();
                const card = cardsIn(city);
                await index().put({ ...card(100, 'short_term_rent'), minNights: 1 });
                await index().put({ ...card(200, 'short_term_rent'), minNights: 3 });
                await index().put({ ...card(300, 'short_term_rent'), minNights: 7 });
                const nightsFrom = (to: string) => prices(city, { stay: dateRange('2030-03-10', to) });

                expect(await nightsFrom('2030-03-11')).toEqual([100]);
                expect(await nightsFrom('2030-03-12')).toEqual([100]);
                expect(await nightsFrom('2030-03-13')).toEqual([100, 200]);
                expect(await nightsFrom('2030-03-17')).toEqual([100, 200, 300]);
                // Without dates the shortest stay does not matter.
                expect(await prices(city)).toEqual([100, 200, 300]);
            });

            it('replaces busy dates marked under the same reference, and frees them once', async () => {
                const city = newId();
                const card = cardsIn(city)(100, 'short_term_rent');
                await index().put(card);
                const isFree = async (from: string, to: string) =>
                    (await search(city, { stay: dateRange(from, to) })).total === 1;

                await index().markBusy({
                    listingId: card.id,
                    ref: 'stay',
                    range: dateRange('2030-03-10', '2030-03-15'),
                });
                await index().markBusy({
                    listingId: card.id,
                    ref: 'stay',
                    range: dateRange('2030-04-10', '2030-04-15'),
                });
                expect([await isFree('2030-03-11', '2030-03-12'), await isFree('2030-04-11', '2030-04-12')]).toEqual([
                    true,
                    false,
                ]);

                await index().markFree(card.id, 'stay');
                await index().markFree(card.id, 'stay');
                expect(await isFree('2030-04-11', '2030-04-12')).toBe(true);
            });

            it('keeps the busy dates of a listing whose card was removed and put back', async () => {
                const city = newId();
                const card = cardsIn(city)(100, 'short_term_rent');
                await index().put(card);
                await index().markBusy({
                    listingId: card.id,
                    ref: 'stay',
                    range: dateRange('2030-03-10', '2030-03-15'),
                });

                await index().remove(card.id);
                await index().put(card);

                expect((await search(city, { stay: dateRange('2030-03-11', '2030-03-12') })).total).toBe(0);
            });

            it('forgets cards and busy dates alike when cleared', async () => {
                const city = newId();
                const card = cardsIn(city)(100, 'short_term_rent');
                await index().put(card);
                await index().markBusy({
                    listingId: card.id,
                    ref: 'stay',
                    range: dateRange('2030-03-10', '2030-03-15'),
                });

                await index().clear();
                await index().put(card);

                expect((await search(city, { stay: dateRange('2030-03-11', '2030-03-12') })).total).toBe(1);
            });

            it('takes part in the unit of work', async () => {
                const city = newId();
                const failed = storage().uow.run(async () => {
                    await index().put(cardsIn(city)(100));
                    throw new Error('boom');
                });

                await expect(failed).rejects.toThrow('boom');
                expect((await search(city)).total).toBe(0);
            });
        });
    },
);
