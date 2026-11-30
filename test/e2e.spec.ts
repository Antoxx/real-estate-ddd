import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/main/composition_root.ts';
import { silentLogger } from '../src/shared/infra/logging/logger.ts';
import { inMemoryPersistence, postgresPersistence, type Persistence } from '../src/main/persistence.ts';
import { connectTestDatabase, TEST_DATABASE_URL } from '../src/shared/infra/persistence/postgres/testing.ts';

const RUB = (amount: number) => ({ amount, currency: 'RUB' });
const APARTMENT = { kind: 'apartment', areaM2: 54, rooms: 2, floor: 3, totalFloors: 9 };
const ADDRESS = { country: 'RU', city: 'Moscow', street: 'Tverskaya', building: '1' };
const shortTerm = (bookingMode: 'instant' | 'request') => ({
    type: 'short_term_rent',
    nightlyRate: RUB(500_000),
    minNights: 2,
    bookingMode,
});

/** The whole application behind HTTP, once per persistence adapter. */
function scenarios(name: string, createPersistence: () => Promise<Persistence>, isEnabled = true) {
    describe.skipIf(!isEnabled)(`application over ${name}`, () => {
        const clock = { time: new Date('2030-01-01T00:00:00Z'), now: () => clock.time };
        let persistence: Persistence;
        let system: ReturnType<typeof buildApp>;
        let emails = 0;

        beforeAll(async () => {
            persistence = await createPersistence();
            system = buildApp({
                persistence,
                holdTtlHour: 24,
                clock,
                logger: silentLogger,
                outboxRetryDelaySec: 30,
            });
        });
        afterAll(() => persistence.close());

        const call = async (
            method: 'get' | 'post',
            path: string,
            as?: string,
            body?: unknown,
            expected = method === 'post' && !/\/[^/]+\/[^/]+\/[a-z]+$/.test(path) ? 201 : 200,
        ) => {
            const pending = request(system.app)[method](path);
            if (as) {
                pending.set('X-Account-Id', as);
            }
            const response = await pending.send(body as object);
            expect(response.status, JSON.stringify(response.body)).toBe(expected);
            return response.body;
        };
        const account = async (accountName: string): Promise<string> =>
            (
                await call('post', '/accounts', undefined, {
                    name: accountName,
                    email: `u${emails++}@${name}.test`,
                })
            ).id;
        const property = async (owner: string, details: object = APARTMENT): Promise<string> =>
            (await call('post', '/properties', owner, { address: ADDRESS, details })).id;
        const listing = async (as: string, propertyId: string, offer: object): Promise<string> => {
            const { id } = await call('post', '/listings', as, { propertyId, offer });
            await call('post', `/listings/${id}/publish`, as);
            return id;
        };
        const book = (as: string, listingId: string, from: string, to: string, expected = 201) =>
            call('post', '/bookings', as, { listingId, from, to }, expected);

        it('answers 400 to a malformed JSON body', async () => {
            const response = await request(system.app)
                .post('/accounts')
                .set('Content-Type', 'application/json')
                .send('{bad');

            expect(response.status).toBe(400);
            expect(response.body.error.code).toBe('invalid_request');
        });

        it('requires a known account', async () => {
            await call('post', '/properties', undefined, { address: ADDRESS, details: APARTMENT }, 401);
            await call('post', '/properties', 'nobody', { address: ADDRESS, details: APARTMENT }, 401);
        });

        it('holds requested dates until the owner confirms, and charges the guest then', async () => {
            const [owner, guest, rival] = [await account('owner'), await account('guest'), await account('rival')];
            const listingId = await listing(owner, await property(owner), shortTerm('request'));

            const booking = await book(guest, listingId, '2030-01-10', '2030-01-15');
            expect(booking).toMatchObject({ status: 'requested', total: RUB(2_500_000) });

            const refused = await book(rival, listingId, '2030-01-12', '2030-01-14', 409);
            expect(refused.error.code).toBe('dates_unavailable');
            await call('post', `/bookings/${booking.id}/confirm`, guest, undefined, 403);

            const confirmed = await call('post', `/bookings/${booking.id}/confirm`, owner);
            expect(confirmed.status).toBe('confirmed');
            expect(system.payments.charges).toContainEqual({
                payerId: guest,
                amount: RUB(2_500_000),
                reference: booking.id,
            });
        });

        it('frees the dates of a request the owner did not answer in time', async () => {
            const [owner, guest, rival] = [await account('owner'), await account('guest'), await account('rival')];
            const listingId = await listing(owner, await property(owner), shortTerm('request'));
            const booking = await book(guest, listingId, '2030-02-10', '2030-02-15');

            clock.time = new Date('2030-01-02T01:00:00Z');
            try {
                expect(await system.booking.expireStaleHolds()).toBe(1);
                expect((await call('get', `/bookings/${booking.id}`, guest)).status).toBe('expired');
                await book(rival, listingId, '2030-02-10', '2030-02-15');
            } finally {
                clock.time = new Date('2030-01-01T00:00:00Z');
            }
        });

        it('confirms an instant booking at once and enforces the minimal stay', async () => {
            const [owner, guest] = [await account('owner'), await account('guest')];
            const listingId = await listing(owner, await property(owner), shortTerm('instant'));
            expect((await book(guest, listingId, '2030-03-01', '2030-03-04')).status).toBe('confirmed');
            const tooShort = await book(guest, listingId, '2030-03-10', '2030-03-11', 400);
            expect(tooShort.error.code).toBe('stay_too_short');
        });

        it('does not offer land by the night, nor two sale listings for one property', async () => {
            const owner = await account('owner');
            const land = await property(owner, { kind: 'land', areaM2: 600, purpose: 'residential' });
            const refused = await call(
                'post',
                '/listings',
                owner,
                { propertyId: land, offer: shortTerm('instant') },
                400,
            );
            expect(refused.error.code).toBe('offer_not_allowed');

            const sale = { type: 'sale', price: RUB(900_000_000) };
            await call('post', '/listings', owner, { propertyId: land, offer: sale });
            const duplicate = await call('post', '/listings', owner, { propertyId: land, offer: sale }, 409);
            expect(duplicate.error.code).toBe('duplicate_listing');
        });

        it('lets an agent list a property only while a mandate covers the offer', async () => {
            const [owner, director, agent] = [
                await account('owner'),
                await account('director'),
                await account('agent'),
            ];
            const propertyId = await property(owner);
            const agency = await call('post', '/agencies', director, { name: 'Best Homes' });
            await call('post', `/agencies/${agency.id}/agents`, director, { agentId: agent });
            const sale = { type: 'sale', price: RUB(1_200_000_000) };

            await call('post', '/listings', agent, { propertyId, offer: sale }, 403);
            const mandate = await call('post', '/mandates', owner, {
                propertyId,
                agencyId: agency.id,
                offerTypes: ['sale'],
                validUntil: '2030-12-31',
            });
            await call('post', '/listings', agent, { propertyId, offer: shortTerm('instant') }, 403);
            const { id } = await call('post', '/listings', agent, { propertyId, offer: sale });

            await call('post', `/mandates/${mandate.id}/revoke`, owner);
            await call('post', `/listings/${id}/publish`, agent, undefined, 403);
            await call('post', `/listings/${id}/publish`, owner);

            const found = await call('get', '/listings?offer_type=sale&max_price=1200000000');
            expect(found.items.map((item: { id: string }) => item.id)).toContain(id);
        });

        it('searches published listings only, by city and price, cheapest first, page by page', async () => {
            const owner = await account('owner');
            const city = `Search-${name}`;
            const inCity = async (price: number) => {
                const { id: propertyId } = await call('post', '/properties', owner, {
                    address: { ...ADDRESS, city },
                    details: APARTMENT,
                });
                return listing(owner, propertyId, { type: 'sale', price: RUB(price) });
            };
            const [dear, cheap, middle] = [await inCity(300), await inCity(100), await inCity(200)];
            const search = (query: string) => call('get', `/listings?city=${city.toUpperCase()}${query}`);

            const all = await search('');
            expect(all.total).toBe(3);
            expect(all.items.map((item: { id: string }) => item.id)).toEqual([cheap, middle, dear]);
            expect(all.items[0]).toMatchObject({
                offerType: 'sale',
                propertyKind: 'apartment',
                price: RUB(100),
                address: { city, street: ADDRESS.street },
            });

            const page = await search('&limit=1&offset=1');
            expect(page.total).toBe(3);
            expect(page.items.map((item: { id: string }) => item.id)).toEqual([middle]);
            expect((await search('&max_price=200')).total).toBe(2);
            expect((await search('&offer_type=short_term_rent')).total).toBe(0);
            await call('get', '/listings?limit=1000', undefined, undefined, 400);

            await call('post', `/listings/${cheap}/suspend`, owner);
            await call('post', `/listings/${dear}/close`, owner);
            expect((await search('')).items.map((item: { id: string }) => item.id)).toEqual([middle]);

            await call('post', `/listings/${cheap}/publish`, owner);
            expect((await search('')).total).toBe(2);
        });

        it('searches short-term listings by free dates', async () => {
            const [owner, guest] = [await account('owner'), await account('guest')];
            const city = `Stay-${name}`;
            const inCity = async (offer: object) => {
                const { id: propertyId } = await call('post', '/properties', owner, {
                    address: { ...ADDRESS, city },
                    details: APARTMENT,
                });
                return listing(owner, propertyId, offer);
            };
            const [instant, onRequest] = [await inCity(shortTerm('instant')), await inCity(shortTerm('request'))];
            await inCity({ type: 'sale', price: RUB(100) });
            const free = async (from: string, to: string) =>
                (await call('get', `/listings?city=${city}&available_from=${from}&available_to=${to}`)).items
                    .map((item: { id: string }) => item.id)
                    .sort();
            const both = [instant, onRequest].sort();

            expect(await free('2030-03-10', '2030-03-15')).toEqual(both);
            expect((await call('get', `/listings?city=${city}`)).total).toBe(3);

            const stay = await book(guest, instant, '2030-03-10', '2030-03-15');
            expect(await free('2030-03-12', '2030-03-14')).toEqual([onRequest]);
            expect(await free('2030-03-14', '2030-03-20')).toEqual([onRequest]);
            // The day one stay ends is free for the next one to start.
            expect(await free('2030-03-15', '2030-03-18')).toEqual(both);
            expect(await free('2030-03-05', '2030-03-10')).toEqual(both);

            const held = await book(guest, onRequest, '2030-03-11', '2030-03-13');
            expect(await free('2030-03-12', '2030-03-14')).toEqual([]);
            await call('post', `/bookings/${held.id}/reject`, owner);
            expect(await free('2030-03-12', '2030-03-14')).toEqual([onRequest]);

            await call('post', `/listings/${instant}/suspend`, owner);
            await call('post', `/bookings/${stay.id}/cancel`, guest);
            expect(await free('2030-03-12', '2030-03-14')).toEqual([onRequest]);
            await call('post', `/listings/${instant}/publish`, owner);
            expect(await free('2030-03-12', '2030-03-14')).toEqual(both);

            await call('get', '/listings?available_from=2030-03-10', undefined, undefined, 400);
            await call('get', '/listings?available_from=2030-03-15&available_to=2030-03-10', undefined, undefined, 400);
        });

        it('frees the dates of an expired request in search once the holds are swept', async () => {
            const [owner, guest] = [await account('owner'), await account('guest')];
            const city = `Sweep-${name}`;
            const { id: propertyId } = await call('post', '/properties', owner, {
                address: { ...ADDRESS, city },
                details: APARTMENT,
            });
            const listingId = await listing(owner, propertyId, shortTerm('request'));
            const found = async () =>
                (await call('get', `/listings?city=${city}&available_from=2030-08-01&available_to=2030-08-05`)).total;
            const startedAt = clock.time;

            await book(guest, listingId, '2030-08-01', '2030-08-05');
            expect(await found()).toBe(0);

            clock.time = new Date(startedAt.getTime() + 25 * 3_600_000);
            expect(await found()).toBe(0);
            await system.booking.expireStaleHolds();
            expect(await found()).toBe(1);
            clock.time = startedAt;
        });

        it('hands a sold property over: owner changes, listings close, future stays are cancelled', async () => {
            const [owner, guest, buyer] = [await account('owner'), await account('guest'), await account('buyer')];
            const propertyId = await property(owner);
            const saleId = await listing(owner, propertyId, { type: 'sale', price: RUB(1_500_000_000) });
            const rentId = await listing(owner, propertyId, shortTerm('instant'));
            const stay = await book(guest, rentId, '2030-06-01', '2030-06-05');

            await call('post', '/deals', owner, { listingId: saleId }, 409);
            const deal = await call('post', '/deals', buyer, { listingId: saleId });
            await call('post', `/deals/${deal.id}/sign`, buyer, undefined, 409);
            await call('post', `/deals/${deal.id}/agree`, buyer, undefined, 403);
            await call('post', `/deals/${deal.id}/agree`, owner);
            await call('post', `/deals/${deal.id}/sign`, buyer);
            expect((await call('post', `/deals/${deal.id}/close`, owner)).status).toBe('closed');

            expect((await call('get', `/properties/${propertyId}`)).ownerId).toBe(buyer);
            expect((await call('get', `/listings/${saleId}`)).status).toBe('closed');
            expect((await call('get', `/listings/${rentId}`)).status).toBe('closed');
            const stillOffered = (await call('get', '/listings?limit=100')).items.map(
                (item: { propertyId: string }) => item.propertyId,
            );
            expect(stillOffered).not.toContain(propertyId);
            expect((await call('get', `/bookings/${stay.id}`, guest)).status).toBe('cancelled');
            expect(system.payments.charges).toContainEqual({
                payerId: buyer,
                amount: RUB(1_500_000_000),
                reference: deal.id,
            });
            await call('post', '/listings', owner, { propertyId, offer: shortTerm('instant') }, 403);
        });

        it('lets only one of two applicants sign when both sign at the same moment', async () => {
            const [owner, first, second] = [await account('owner'), await account('first'), await account('second')];
            const propertyId = await property(owner);
            const saleId = await listing(owner, propertyId, { type: 'sale', price: RUB(700_000_000) });
            const deals = [];
            for (const applicant of [first, second]) {
                const deal = await call('post', '/deals', applicant, { listingId: saleId });
                await call('post', `/deals/${deal.id}/agree`, owner);
                deals.push({ id: deal.id, applicant });
            }

            // Over HTTP the two requests rarely overlap, so this only shows the answer a loser gets.
            // The overlap itself is forced in deal_repository.contract.spec.ts.
            const answers = await Promise.all(
                deals.map(({ id, applicant }) =>
                    request(system.app).post(`/deals/${id}/sign`).set('X-Account-Id', applicant).send(),
                ),
            );

            expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
            expect(answers.find((answer) => answer.status === 409)?.body.error.code).toBe('listing_taken');
            const statuses = await Promise.all(
                deals.map(async ({ id, applicant }) => (await call('get', `/deals/${id}`, applicant)).status),
            );
            expect(statuses.sort()).toEqual(['signed', 'terms_agreed']);
        });

        it('notifies the applicant about the deal after it has committed, and again after a failure', async () => {
            const [owner, buyer] = [await account('owner'), await account('buyer')];
            const propertyId = await property(owner);
            const saleId = await listing(owner, propertyId, { type: 'sale', price: RUB(900_000_000) });
            const deal = await call('post', '/deals', buyer, { listingId: saleId });
            await call('post', `/deals/${deal.id}/agree`, owner);
            const told = () =>
                system.notifier.sent.filter((sent) => sent.subject === deal.id).map((sent) => sent.template);
            await system.outbox.drain();

            await call('post', `/deals/${deal.id}/sign`, buyer);
            expect(told()).toEqual([]);
            await system.outbox.drain();
            expect(told()).toEqual(['deal_signed']);
            expect(system.notifier.sent.at(-1)).toMatchObject({ recipientId: buyer });

            // The provider is down: the deal closes anyway, and the news arrives with the retry.
            system.notifier.failuresLeft = 1;
            const startedAt = clock.time;
            expect((await call('post', `/deals/${deal.id}/close`, owner)).status).toBe('closed');
            await system.outbox.drain();
            expect(told()).toEqual(['deal_signed']);

            clock.time = new Date(startedAt.getTime() + 60_000);
            await system.outbox.drain();
            await system.outbox.drain();
            expect(told()).toEqual(['deal_signed', 'deal_closed']);
            clock.time = startedAt;
        });

        it('does not notify about a signing that a synchronous subscriber refused', async () => {
            const [owner, guest, tenant] = [await account('owner'), await account('guest'), await account('tenant')];
            const propertyId = await property(owner);
            const leaseListing = await listing(owner, propertyId, {
                type: 'long_term_rent',
                monthlyRent: RUB(8_000_000),
                deposit: RUB(8_000_000),
                minTermMonths: 6,
            });
            const rentId = await listing(owner, propertyId, shortTerm('instant'));
            await book(guest, rentId, '2030-04-10', '2030-04-14');
            const deal = await call('post', '/deals', tenant, {
                listingId: leaseListing,
                lease: { startDate: '2030-04-01', months: 12 },
            });
            await call('post', `/deals/${deal.id}/agree`, owner);

            await call('post', `/deals/${deal.id}/sign`, tenant, undefined, 409);
            await system.outbox.drain();

            expect(system.notifier.sent.filter((sent) => sent.subject === deal.id)).toEqual([]);
        });

        it('does not let a lease be signed over a guest stay, and takes the property off short-term rent after', async () => {
            const [owner, guest, tenant] = [await account('owner'), await account('guest'), await account('tenant')];
            const propertyId = await property(owner);
            const leaseListing = await listing(owner, propertyId, {
                type: 'long_term_rent',
                monthlyRent: RUB(8_000_000),
                deposit: RUB(8_000_000),
                minTermMonths: 6,
            });
            const rentId = await listing(owner, propertyId, shortTerm('instant'));
            const stay = await book(guest, rentId, '2030-04-10', '2030-04-14');

            const tooShort = await call(
                'post',
                '/deals',
                tenant,
                { listingId: leaseListing, lease: { startDate: '2030-04-01', months: 3 } },
                400,
            );
            expect(tooShort.error.code).toBe('lease_too_short');
            const deal = await call('post', '/deals', tenant, {
                listingId: leaseListing,
                lease: { startDate: '2030-04-01', months: 12 },
            });
            await call('post', `/deals/${deal.id}/agree`, owner);

            const blocked = await call('post', `/deals/${deal.id}/sign`, tenant, undefined, 409);
            expect(blocked.error.code).toBe('dates_unavailable');
            // The refusal came from a subscriber, after others had reacted: everything is rolled back.
            expect((await call('get', `/deals/${deal.id}`, tenant)).status).toBe('terms_agreed');
            expect((await call('get', `/listings/${leaseListing}`)).status).toBe('published');
            expect((await call('get', `/listings/${rentId}`)).status).toBe('published');

            await call('post', `/bookings/${stay.id}/cancel`, guest);
            await call('post', `/deals/${deal.id}/sign`, tenant);
            expect((await call('get', `/listings/${leaseListing}`)).status).toBe('closed');
            expect((await call('get', `/listings/${rentId}`)).status).toBe('suspended');
            // The lease term is busy in search too: the listing would not match even if it were resumed.
            await call('post', `/listings/${rentId}/publish`, owner);
            const duringLease = await call(
                'get',
                '/listings?limit=100&available_from=2030-06-01&available_to=2030-06-05',
            );
            expect(duringLease.items.map((item: { id: string }) => item.id)).not.toContain(rentId);
            await call('post', `/listings/${rentId}/suspend`, owner);
            const refused = await book(guest, rentId, '2030-05-01', '2030-05-05', 409);
            expect(refused.error.code).toBe('listing_not_bookable');
        });
    });
}

scenarios('memory', async () => inMemoryPersistence());

scenarios(
    'postgres',
    async () => {
        await (await connectTestDatabase()).close();
        return postgresPersistence(TEST_DATABASE_URL!);
    },
    !!TEST_DATABASE_URL,
);
