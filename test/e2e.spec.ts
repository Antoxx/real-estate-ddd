import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/main/composition_root.ts';
import { errorSchema } from '../src/shared/infra/http/http.ts';
import { findRouteDoc } from '../src/shared/infra/http/openapi.ts';
import { silentLogger } from '../src/shared/infra/logging/logger.ts';
import { asId } from '../src/shared/kernel/ids.ts';
import {
    inMemoryPersistence,
    postgresPersistence,
    postgresSchemas,
    type Persistence,
} from '../src/main/persistence.ts';
import { connectTestDatabase, TEST_DATABASE_URL } from '../src/shared/infra/persistence/postgres/testing.ts';

const RUB = (amount: number) => ({ amount, currency: 'RUB' });
const PASSWORD = 'correct horse battery';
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
                // Real hashing costs a tenth of a second per password; the tests register hundreds.
                passwordHashCost: 10,
                sessionTtlHour: 24 * 365,
                leaseSigningTimeoutMin: 10,
            });
        });
        afterAll(() => persistence.close());

        /** Every answer of every scenario must be what the description of the API promises. */
        const assertDescribed = (method: string, path: string, status: number, body: unknown) => {
            const doc = findRouteDoc(system.apiDocs, method, path);
            expect(doc, `${method.toUpperCase()} ${path} is not described`).toBeDefined();
            const schema = status === doc?.status ? doc.response : errorSchema;
            const result = schema.safeParse(body);
            expect(result.error?.issues, `${method.toUpperCase()} ${path} answered ${status}`).toBeUndefined();
        };

        const tokens = new Map<string, string>();
        /** The header for a call on behalf of an account; somebody who never logged in has no real token. */
        const bearer = (accountId: string) => `Bearer ${tokens.get(accountId) ?? accountId}`;

        const call = async (
            method: 'get' | 'post',
            path: string,
            as?: string,
            body?: unknown,
            expected = method === 'post' && !/\/[^/]+\/[^/]+\/[a-z]+$/.test(path) ? 201 : 200,
        ) => {
            const pending = request(system.app)[method](path);
            if (as) {
                pending.set('Authorization', bearer(as));
            }
            const response = await pending.send(body as object);
            expect(response.status, JSON.stringify(response.body)).toBe(expected);
            assertDescribed(method, path, response.status, response.body);
            return response.body;
        };
        /** Registers an account, logs in as it and puts a card on file; the token is kept for the calls made on its behalf. */
        const account = async (accountName: string, cardToken: string | null = 'pm_card_visa'): Promise<string> => {
            const email = `u${emails++}@${name}.test`;
            const { id } = await call('post', '/accounts', undefined, { name: accountName, email, password: PASSWORD });
            const { token } = await call('post', '/sessions', undefined, { email, password: PASSWORD });
            tokens.set(id, token);
            if (cardToken) {
                await call('post', '/payment-methods', id, { token: cardToken });
            }
            return id;
        };
        const property = async (owner: string, details: object = APARTMENT): Promise<string> =>
            (await call('post', '/properties', owner, { address: ADDRESS, details })).id;
        const listing = async (as: string, propertyId: string, offer: object): Promise<string> => {
            const { id } = await call('post', '/listings', as, { propertyId, offer });
            await call('post', `/listings/${id}/publish`, as);
            return id;
        };
        /**
         * Asks for dates and waits for what follows after the commit, the payment above all: the
         * answer of the request itself says `awaiting_payment` for an instant booking.
         */
        const askFor = (as: string, listingId: string, from: string, to: string, expected = 201) =>
            call('post', '/bookings', as, { listingId, from, to }, expected);
        const book = async (as: string, listingId: string, from: string, to: string, expected = 201) => {
            const asked = await askFor(as, listingId, from, to, expected);
            if (expected !== 201) {
                return asked;
            }
            await system.outbox.drain();
            return call('get', `/bookings/${asked.id}`, as);
        };
        /**
         * The owner's side closes a deal; the answer is the deal after the payment was tried. Once
         * a purchase is closed the seller is a stranger to it, so the applicant reads it then.
         */
        const close = async (as: string, dealId: string, readAs = as) => {
            expect((await call('post', `/deals/${dealId}/close`, as)).status).toBe('closing');
            await system.outbox.drain();
            return call('get', `/deals/${dealId}`, readAs);
        };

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

        describe('authentication', () => {
            const raw = (method: 'get' | 'post', path: string, authorization?: string) => {
                const pending = request(system.app)[method](path);
                return authorization === undefined ? pending : pending.set('Authorization', authorization);
            };
            const register = (email: string, password = PASSWORD, expected = 201) =>
                call('post', '/accounts', undefined, { name: 'Ann', email, password }, expected);
            const logIn = (email: string, password = PASSWORD, expected = 201) =>
                call('post', '/sessions', undefined, { email, password }, expected);

            it('gives a token for the right email and password, and the token says who is calling', async () => {
                const email = `login@${name}.test`;
                const { id } = await register(email);

                const session = await logIn(email.toUpperCase());

                expect(session).toMatchObject({ accountId: id });
                expect(session.token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
                const created = await raw('post', '/properties', `Bearer ${session.token}`).send({
                    address: ADDRESS,
                    details: APARTMENT,
                });
                expect(created.body.ownerId).toBe(id);
            });

            it('answers the same to a wrong password and to an email nobody has', async () => {
                const email = `wrong@${name}.test`;
                await register(email);

                const wrongPassword = await logIn(email, 'not the password at all', 401);
                const noAccount = await logIn(`nobody@${name}.test`, PASSWORD, 401);

                expect(wrongPassword.error).toEqual(noAccount.error);
                expect(wrongPassword.error.message).toBe('Wrong email or password');
            });

            it('refuses a password that is too short, and never shows a password or its hash', async () => {
                const refused = await register(`short@${name}.test`, 'too short', 400);
                expect(refused.error.code).toBe('weak_password');

                const created = await register(`shown@${name}.test`);
                expect(Object.keys(created).sort()).toEqual(['email', 'id', 'name', 'version']);
            });

            it('stops accepting a token after a logout, and only that token', async () => {
                const email = `logout@${name}.test`;
                await register(email);
                const [first, second] = [await logIn(email), await logIn(email)];
                const whoAmI = async (token: string) =>
                    (await raw('post', '/properties', `Bearer ${token}`).send({ address: ADDRESS, details: APARTMENT }))
                        .status;

                const loggedOut = await raw('post', '/sessions/current/revoke', `Bearer ${first.token}`).send();

                expect(loggedOut.body).toEqual({ status: 'logged_out' });
                expect(await whoAmI(first.token)).toBe(401);
                expect(await whoAmI(second.token)).toBe(201);
                expect((await raw('post', '/sessions/current/revoke').send()).status).toBe(401);
            });

            it('stops accepting a token when its session has run out', async () => {
                const email = `expiry@${name}.test`;
                await register(email);
                const session = await logIn(email);
                const startedAt = clock.time;
                const status = async () => (await raw('get', '/listings?limit=1', `Bearer ${session.token}`)).status;

                clock.time = new Date(Date.parse(session.expiresAt) - 1);
                expect(await status()).toBe(200);
                clock.time = new Date(session.expiresAt);
                expect(await status()).toBe(401);
                clock.time = startedAt;
            });

            it('refuses a header that proves nothing, even where no login is needed', async () => {
                for (const header of ['Bearer no-such-token', 'Basic dXNlcjpwYXNz', 'Bearer', '']) {
                    expect((await raw('get', '/listings', header)).status, header).toBe(401);
                }
                expect((await raw('get', '/listings')).status).toBe(200);
            });

            it('no longer takes the word of the caller for who they are', async () => {
                const id = await account('owner');

                const response = await request(system.app)
                    .post('/properties')
                    .set('X-Account-Id', id)
                    .send({ address: ADDRESS, details: APARTMENT });

                expect(response.status).toBe(401);
            });
        });

        it('holds requested dates until the owner confirms, and charges the guest then', async () => {
            const [owner, guest, rival] = [await account('owner'), await account('guest'), await account('rival')];
            const listingId = await listing(owner, await property(owner), shortTerm('request'));

            const booking = await book(guest, listingId, '2030-01-10', '2030-01-15');
            expect(booking).toMatchObject({ status: 'requested', total: RUB(2_500_000) });

            const refused = await book(rival, listingId, '2030-01-12', '2030-01-14', 409);
            expect(refused.error.code).toBe('dates_unavailable');
            await call('post', `/bookings/${booking.id}/confirm`, guest, undefined, 403);

            // The host's answer agrees the stay; it is confirmed when the guest is charged.
            const accepted = await call('post', `/bookings/${booking.id}/confirm`, owner);
            expect(accepted.status).toBe('awaiting_payment');
            expect(system.payments.charges.filter((taken) => taken.reference === booking.id)).toEqual([]);
            await book(rival, listingId, '2030-01-12', '2030-01-14', 409);

            await system.outbox.drain();
            expect((await call('get', `/bookings/${booking.id}`, guest)).status).toBe('confirmed');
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

        describe('payments', () => {
            const DECLINED = 'pm_card_chargeCustomerFail';
            const chargesFor = (reference: string) =>
                system.payments.charges.filter((taken) => taken.reference === reference);

            it('shows the card on file without what could charge it, and replaces it with a new one', async () => {
                const payer = await account('payer', null);
                await call('get', '/payment-methods/current', payer, undefined, 404);
                await call('post', '/payment-methods', undefined, { token: 'pm_card_visa' }, 401);

                expect(await call('post', '/payment-methods', payer, { token: 'pm_card_visa' })).toEqual({
                    brand: 'visa',
                    last4: '4242',
                });
                await call('post', '/payment-methods', payer, { token: DECLINED });

                expect(await call('get', '/payment-methods/current', payer)).toEqual({ brand: 'visa', last4: '0341' });
            });

            it('refuses a token the provider does not know', async () => {
                const payer = await account('payer', null);

                const unknown = await call('post', '/payment-methods', payer, { token: 'tok_nothing' }, 409);
                await call('post', '/payment-methods', payer, { token: 'not a token' }, 400);

                expect(unknown.error.code).toBe('card_refused');
            });

            it('does not take a booking from a guest who could not pay for it', async () => {
                const [owner, guest] = [await account('owner'), await account('guest', null)];
                const listingId = await listing(owner, await property(owner), shortTerm('request'));

                const refused = await book(guest, listingId, '2030-03-01', '2030-03-04', 409);
                await call('post', '/payment-methods', guest, { token: 'pm_card_visa' });

                expect(refused.error.code).toBe('no_payment_method');
                expect((await book(guest, listingId, '2030-03-01', '2030-03-04')).status).toBe('requested');
            });

            const toldOf = (subject: string, recipientId: string) =>
                system.notifier.sent
                    .filter((sent) => sent.subject === subject && sent.recipientId === recipientId)
                    .map((sent) => sent.template);

            it('ends an instant booking whose card is declined, tells the guest and frees the dates', async () => {
                const [owner, broke, guest] = [
                    await account('owner'),
                    await account('broke', DECLINED),
                    await account('guest'),
                ];
                const listingId = await listing(owner, await property(owner), shortTerm('instant'));

                // The dates are taken while the money is on its way: nobody else gets them meanwhile.
                const asked = await askFor(broke, listingId, '2030-03-01', '2030-03-04');
                expect(asked.status).toBe('awaiting_payment');
                await askFor(guest, listingId, '2030-03-01', '2030-03-04', 409);

                await system.outbox.drain();

                expect(await call('get', `/bookings/${asked.id}`, broke)).toMatchObject({
                    status: 'payment_failed',
                    paymentFailure: 'payment_declined',
                });
                expect(toldOf(asked.id, broke)).toEqual(['booking_payment_failed']);
                expect(chargesFor(asked.id)).toEqual([]);
                expect((await book(guest, listingId, '2030-03-01', '2030-03-04')).status).toBe('confirmed');
            });

            it('ends a request the host accepted when the card is declined', async () => {
                const [owner, guest] = [await account('owner'), await account('guest', DECLINED)];
                const listingId = await listing(owner, await property(owner), shortTerm('request'));
                const booking = await book(guest, listingId, '2030-03-01', '2030-03-04');

                expect((await call('post', `/bookings/${booking.id}/confirm`, owner)).status).toBe('awaiting_payment');
                await system.outbox.drain();

                expect((await call('get', `/bookings/${booking.id}`, guest)).status).toBe('payment_failed');
                expect(toldOf(booking.id, guest)).toEqual(['booking_payment_failed']);
                await call('post', `/bookings/${booking.id}/confirm`, owner, undefined, 409);
                // A new card does not bring the stay back: the guest asks again.
                await call('post', '/payment-methods', guest, { token: 'pm_card_visa' });
                expect((await book(guest, listingId, '2030-03-01', '2030-03-04')).status).toBe('requested');
            });

            it('does not let a stay be called off while it is being paid for', async () => {
                const [owner, guest] = [await account('owner'), await account('guest')];
                const listingId = await listing(owner, await property(owner), shortTerm('instant'));
                const asked = await askFor(guest, listingId, '2030-03-01', '2030-03-04');

                const early = await call('post', `/bookings/${asked.id}/cancel`, guest, undefined, 409);
                await system.outbox.drain();

                expect(early.error.code).toBe('payment_in_progress');
                expect((await call('post', `/bookings/${asked.id}/cancel`, guest)).status).toBe('cancelled');
            });

            it('charges once when the answer of the provider is lost and the payment is tried again', async () => {
                const [owner, guest] = [await account('owner'), await account('guest')];
                const listingId = await listing(owner, await property(owner), shortTerm('instant'));
                await system.outbox.drain();
                const startedAt = clock.time;

                // The money is taken, the answer is not heard: the stay keeps waiting.
                system.payments.lostChargeAnswersLeft = 1;
                const stay = await book(guest, listingId, '2030-03-01', '2030-03-04');
                expect(stay.status).toBe('awaiting_payment');
                expect(chargesFor(stay.id)).toHaveLength(1);

                clock.time = new Date(startedAt.getTime() + 60_000);
                await system.outbox.drain();

                expect((await call('get', `/bookings/${stay.id}`, guest)).status).toBe('confirmed');
                expect(chargesFor(stay.id)).toEqual([{ payerId: guest, amount: RUB(1_500_000), reference: stay.id }]);
                clock.time = startedAt;
            });

            const signedSale = async (owner: string, buyer: string, propertyId: string) => {
                const saleId = await listing(owner, propertyId, { type: 'sale', price: RUB(700_000_000) });
                const deal = await call('post', '/deals', buyer, { listingId: saleId });
                await call('post', `/deals/${deal.id}/agree`, owner);
                await call('post', `/deals/${deal.id}/sign`, buyer);
                return deal.id as string;
            };

            it('keeps a deal signed and the property with its owner when the buyer cannot be charged', async () => {
                const [owner, buyer] = [await account('owner'), await account('buyer', DECLINED)];
                const propertyId = await property(owner);
                const dealId = await signedSale(owner, buyer, propertyId);

                expect(await close(owner, dealId)).toMatchObject({
                    status: 'signed',
                    closingFailure: 'payment_declined',
                });
                expect((await call('get', `/properties/${propertyId}`)).ownerId).toBe(owner);
                expect(toldOf(dealId, buyer)).toEqual(['deal_signed', 'deal_closing_failed']);

                // With a card that works the same deal closes, and the buyer pays once.
                await call('post', '/payment-methods', buyer, { token: 'pm_card_visa' });
                expect(await close(owner, dealId, buyer)).toMatchObject({ status: 'closed', closingFailure: null });
                expect((await call('get', `/properties/${propertyId}`)).ownerId).toBe(buyer);
                expect(chargesFor(dealId)).toEqual([{ payerId: buyer, amount: RUB(700_000_000), reference: dealId }]);
            });

            it('says so when a buyer without a card cannot pay', async () => {
                const [owner, buyer] = [await account('owner'), await account('buyer', null)];
                const dealId = await signedSale(owner, buyer, await property(owner));

                expect((await close(owner, dealId)).closingFailure).toBe('no_payment_method');
            });

            it('closes a sale after the retry when a stay of the property was still being paid for', async () => {
                const [owner, guest, buyer] = [await account('owner'), await account('guest'), await account('buyer')];
                const propertyId = await property(owner);
                const rentId = await listing(owner, propertyId, shortTerm('instant'));
                const dealId = await signedSale(owner, buyer, propertyId);
                await system.outbox.drain();
                const startedAt = clock.time;

                // The stay is charged, but nobody heard the answer: it still awaits its payment
                // when the sale tries to cancel it, so the closing steps back and waits as well.
                system.payments.lostChargeAnswersLeft = 1;
                const stay = await askFor(guest, rentId, '2030-06-01', '2030-06-05');
                expect((await close(owner, dealId)).status).toBe('closing');
                expect((await call('get', `/properties/${propertyId}`)).ownerId).toBe(owner);

                clock.time = new Date(startedAt.getTime() + 60_000);
                await system.outbox.drain();

                expect((await call('get', `/deals/${dealId}`, buyer)).status).toBe('closed');
                expect((await call('get', `/properties/${propertyId}`)).ownerId).toBe(buyer);
                expect(await call('get', `/bookings/${stay.id}`, guest)).toMatchObject({
                    status: 'cancelled',
                    refund: stay.total,
                });
                // The buyer was asked for the money twice and paid once.
                expect(chargesFor(dealId)).toHaveLength(1);
                expect(chargesFor(stay.id)).toHaveLength(1);
                clock.time = startedAt;
            });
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

            const found = await call('get', '/listings?offer_type=sale&currency=RUB&max_price=1200000000');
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

            // Page by page: the cursor of one page asks for the next; the last page has none.
            const first = await search('&limit=1');
            expect(first).toMatchObject({ total: 3, items: [{ id: cheap }] });
            const page = await search(`&limit=1&after=${first.nextCursor}`);
            expect(page.total).toBe(3);
            expect(page.items.map((item: { id: string }) => item.id)).toEqual([middle]);
            const last = await search(`&limit=1&after=${page.nextCursor}`);
            expect(last).toMatchObject({ items: [{ id: dear }], nextCursor: null });
            expect(all.nextCursor).toBeNull();
            await call('get', `/listings?city=${city}&after=not-a-cursor`, undefined, undefined, 400);
            const gone = await call('get', `/listings?city=${city}&offset=1`, undefined, undefined, 400);
            expect(gone.error.message).toContain('offset is gone');
            expect((await search('&currency=RUB&max_price=200')).total).toBe(2);
            expect((await search('&currency=USD')).total).toBe(0);
            // A price cap without a currency is not an amount of money.
            const refused = await call('get', `/listings?city=${city}&max_price=200`, undefined, undefined, 400);
            expect(refused.error.message).toContain('needs currency');
            await call('get', `/listings?city=${city}&currency=rub`, undefined, undefined, 400);
            expect((await search('&offer_type=short_term_rent')).total).toBe(0);
            await call('get', '/listings?limit=1000', undefined, undefined, 400);

            await call('post', `/listings/${cheap}/suspend`, owner);
            await call('post', `/listings/${dear}/close`, owner);
            expect((await search('')).items.map((item: { id: string }) => item.id)).toEqual([middle]);

            await call('post', `/listings/${cheap}/publish`, owner);
            expect((await search('')).total).toBe(2);
        });

        it('rebuilds the search read model from the listings and the calendars', async () => {
            const [owner, guest] = [await account('owner'), await account('guest')];
            const city = `Rebuild-${name}`;
            const inCity = async (offer: object) => {
                const { id: propertyId } = await call('post', '/properties', owner, {
                    address: { ...ADDRESS, city },
                    details: APARTMENT,
                });
                return listing(owner, propertyId, offer);
            };
            const [booked, free, suspended] = [
                await inCity(shortTerm('instant')),
                await inCity(shortTerm('instant')),
                await inCity(shortTerm('instant')),
            ];
            const stay = await book(guest, booked, '2031-09-10', '2031-09-15');
            await call('post', `/listings/${suspended}/suspend`, owner);
            const ids = async (query = '') =>
                (await call('get', `/listings?city=${city}${query}`)).items
                    .map((item: { id: string }) => item.id)
                    .sort();
            const onDates = '&available_from=2031-09-12&available_to=2031-09-14';
            expect(await ids()).toEqual([booked, free].sort());
            expect(await ids(onDates)).toEqual([free]);

            // The read model goes wrong in every way it can: a card is lost, a card that should
            // not be there appears, a busy range is lost, a busy range that never was appears.
            const index = persistence.listingSearch;
            await index.remove(asId(free));
            await index.put({
                id: asId(suspended),
                propertyId: asId('gone'),
                propertyKind: 'apartment',
                offerType: 'short_term_rent',
                price: RUB(1),
                address: { ...ADDRESS, city },
                minNights: 1,
            });
            await index.markFree(asId(booked), stay.id);
            await index.markBusy({
                listingId: asId(suspended),
                ref: 'never-was',
                range: { from: '2031-01-01', to: '2032-01-01' },
            });
            expect(await ids()).toEqual([booked, suspended].sort());
            expect(await ids(onDates)).toEqual([booked]);

            const rebuilt = await system.rebuildSearch();

            expect(rebuilt.listings).toBeGreaterThanOrEqual(2);
            expect(rebuilt.busyDates).toBeGreaterThanOrEqual(1);
            expect(await ids()).toEqual([booked, free].sort());
            expect(await ids(onDates)).toEqual([free]);
            // The invented busy range is gone too: the suspended listing is free once it is back.
            await call('post', `/listings/${suspended}/publish`, owner);
            expect(await ids(onDates)).toEqual([free, suspended].sort());

            // A rebuild of a read model that is right changes nothing.
            await system.rebuildSearch();
            expect(await ids(onDates)).toEqual([free, suspended].sort());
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

        it('does not offer a listing for a stay shorter than it takes', async () => {
            const owner = await account('owner');
            const city = `Short-${name}`;
            const inCity = async (minNights: number) => {
                const { id: propertyId } = await call('post', '/properties', owner, {
                    address: { ...ADDRESS, city },
                    details: APARTMENT,
                });
                return listing(owner, propertyId, { ...shortTerm('instant'), minNights });
            };
            const [anyStay, threeNights] = [await inCity(1), await inCity(3)];
            const found = async (from: string, to: string): Promise<{ id: string; minNights: number }[]> =>
                (await call('get', `/listings?city=${city}&available_from=${from}&available_to=${to}`)).items;
            const ids = (items: { id: string }[]) => items.map((item) => item.id).sort();

            expect(ids(await found('2032-03-10', '2032-03-12'))).toEqual([anyStay]);
            const forThree = await found('2032-03-10', '2032-03-13');
            expect(ids(forThree)).toEqual([anyStay, threeNights].sort());
            expect(forThree.map((item) => item.minNights).sort()).toEqual([1, 3]);
            // What search offers can be booked: the stay it left out is refused, the one it offered is not.
            const guest = await account('guest');
            expect((await book(guest, threeNights, '2032-03-10', '2032-03-12', 400)).error.code).toBe('stay_too_short');
            await book(guest, threeNights, '2032-03-10', '2032-03-13');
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
            // Until the buyer has paid, nothing is handed over.
            expect((await call('post', `/deals/${deal.id}/close`, owner)).status).toBe('closing');
            expect((await call('get', `/properties/${propertyId}`)).ownerId).toBe(owner);
            expect((await call('get', `/bookings/${stay.id}`, guest)).status).toBe('confirmed');
            await call('post', `/deals/${deal.id}/close`, owner, undefined, 409);

            await system.outbox.drain();
            expect((await call('get', `/deals/${deal.id}`, buyer)).status).toBe('closed');
            expect((await call('get', `/properties/${propertyId}`)).ownerId).toBe(buyer);
            expect((await call('get', `/listings/${saleId}`)).status).toBe('closed');
            expect((await call('get', `/listings/${rentId}`)).status).toBe('closed');
            const stillOffered = (await call('get', '/listings?limit=100')).items.map(
                (item: { propertyId: string }) => item.propertyId,
            );
            expect(stillOffered).not.toContain(propertyId);
            expect((await call('get', `/bookings/${stay.id}`, guest)).status).toBe('cancelled');
            await system.outbox.drain();
            expect(
                system.notifier.sent.filter((sent) => sent.subject === stay.id).map((sent) => sent.template),
            ).toEqual(['booking_confirmed', 'booking_cancelled_property_sold']);
            // The guest did not break the promise, so the whole stay is paid back.
            expect(system.payments.refunds.filter((refund) => refund.reference === stay.id)).toMatchObject([
                { payeeId: guest, amount: stay.total },
            ]);
            expect(system.payments.charges).toContainEqual({
                payerId: buyer,
                amount: RUB(1_500_000_000),
                reference: deal.id,
            });
            await call('post', '/listings', owner, { propertyId, offer: shortTerm('instant') }, 403);
        });

        /** What an account was told about one booking, in order. */
        const toldAbout = (bookingId: string, recipientId: string) =>
            system.notifier.sent
                .filter((sent) => sent.subject === bookingId && sent.recipientId === recipientId)
                .map((sent) => sent.template);

        it('tells the host about a request and the guest about the answer', async () => {
            const [owner, guest] = [await account('owner'), await account('guest')];
            const listingId = await listing(owner, await property(owner), shortTerm('request'));
            const accepted = await askFor(guest, listingId, '2031-01-10', '2031-01-15');
            const declined = await askFor(guest, listingId, '2031-02-10', '2031-02-15');

            expect(toldAbout(accepted.id, owner)).toEqual([]);
            await system.outbox.drain();
            expect(toldAbout(accepted.id, owner)).toEqual(['booking_requested']);
            expect(toldAbout(accepted.id, guest)).toEqual([]);

            await call('post', `/bookings/${accepted.id}/confirm`, owner);
            await call('post', `/bookings/${declined.id}/reject`, owner);
            await system.outbox.drain();

            expect(toldAbout(accepted.id, guest)).toEqual(['booking_confirmed']);
            expect(toldAbout(declined.id, guest)).toEqual(['booking_rejected']);
            expect(toldAbout(accepted.id, owner)).toEqual(['booking_requested']);
        });

        it('tells the other side when a stay is called off, and the guest when a request expires', async () => {
            const [owner, guest] = [await account('owner'), await account('guest')];
            const instant = await listing(owner, await property(owner), shortTerm('instant'));
            const onRequest = await listing(owner, await property(owner), shortTerm('request'));
            const byGuest = await book(guest, instant, '2031-03-10', '2031-03-15');
            const byHost = await book(guest, instant, '2031-04-10', '2031-04-15');
            const unanswered = await book(guest, onRequest, '2031-05-10', '2031-05-15');
            const startedAt = clock.time;

            await call('post', `/bookings/${byGuest.id}/cancel`, guest);
            await call('post', `/bookings/${byHost.id}/cancel`, owner);
            clock.time = new Date(startedAt.getTime() + 25 * 3_600_000);
            await system.booking.expireStaleHolds();
            await system.outbox.drain();

            expect(toldAbout(byGuest.id, guest)).toEqual(['booking_confirmed']);
            expect(toldAbout(byGuest.id, owner)).toEqual(['booking_cancelled_by_guest']);
            expect(toldAbout(byHost.id, guest)).toEqual(['booking_confirmed', 'booking_cancelled_by_host']);
            expect(toldAbout(byHost.id, owner)).toEqual([]);
            expect(toldAbout(unanswered.id, guest)).toEqual(['booking_expired']);
            clock.time = startedAt;
        });

        it('tells a thing once even when the provider accepted it and the answer was lost', async () => {
            const [owner, guest] = [await account('owner'), await account('guest')];
            const listingId = await listing(owner, await property(owner), shortTerm('instant'));
            await system.outbox.drain();
            const startedAt = clock.time;
            const repeatsBefore = system.notifier.repeatsIgnored;

            // The provider gets the notification, but the delivery looks failed and is retried.
            system.notifier.lostAnswersLeft = 1;
            const stay = await book(guest, listingId, '2031-07-10', '2031-07-15');
            await system.outbox.drain();
            expect(toldAbout(stay.id, guest)).toEqual(['booking_confirmed']);

            clock.time = new Date(startedAt.getTime() + 60_000);
            await system.outbox.drain();

            expect(toldAbout(stay.id, guest)).toEqual(['booking_confirmed']);
            expect(system.notifier.repeatsIgnored).toBe(repeatsBefore + 1);

            // Another event about the same booking is news, not a repeat.
            await call('post', `/bookings/${stay.id}/cancel`, owner);
            await system.outbox.drain();
            expect(toldAbout(stay.id, guest)).toEqual(['booking_confirmed', 'booking_cancelled_by_host']);
            clock.time = startedAt;
        });

        /** What was paid back for a booking. */
        const refundsFor = (bookingId: string) =>
            system.payments.refunds.filter((refund) => refund.reference === bookingId).map((refund) => refund.amount);

        it('pays a guest back by how long before the arrival they cancel', async () => {
            const [owner, guest] = [await account('owner'), await account('guest')];
            const stayFrom = async (from: string, to: string) =>
                book(guest, await listing(owner, await property(owner), shortTerm('instant')), from, to);
            // Today is 2030-01-01; every stay is two nights for 1 000 000.
            const [early, late, lastMinute] = [
                await stayFrom('2030-01-08', '2030-01-10'),
                await stayFrom('2030-01-07', '2030-01-09'),
                await stayFrom('2030-01-02', '2030-01-04'),
            ];

            const answers = [];
            for (const stay of [early, late, lastMinute]) {
                answers.push(await call('post', `/bookings/${stay.id}/cancel`, guest));
            }

            // The amount is decided at once and shown in the answer; the money moves after the commit.
            expect(answers.map((answer) => answer.refund)).toEqual([RUB(1_000_000), RUB(500_000), RUB(0)]);
            expect(refundsFor(early.id)).toEqual([]);
            await system.outbox.drain();

            expect(refundsFor(early.id)).toEqual([RUB(1_000_000)]);
            expect(refundsFor(late.id)).toEqual([RUB(500_000)]);
            expect(refundsFor(lastMinute.id)).toEqual([]);
            expect(system.payments.refunds.find((refund) => refund.reference === early.id)?.payeeId).toBe(guest);
        });

        it('pays everything back when the host cancels, and nothing for a request that was not paid', async () => {
            const [owner, guest] = [await account('owner'), await account('guest')];
            const paid = await book(
                guest,
                await listing(owner, await property(owner), shortTerm('instant')),
                '2030-01-02',
                '2030-01-04',
            );
            const unpaid = await book(
                guest,
                await listing(owner, await property(owner), shortTerm('request')),
                '2030-02-10',
                '2030-02-12',
            );

            const byHost = await call('post', `/bookings/${paid.id}/cancel`, owner);
            const unpaidCancelled = await call('post', `/bookings/${unpaid.id}/cancel`, guest);
            await system.outbox.drain();

            expect(byHost.refund).toEqual(RUB(1_000_000));
            expect(refundsFor(paid.id)).toEqual([RUB(1_000_000)]);
            expect(unpaidCancelled.refund).toEqual(RUB(0));
            expect(refundsFor(unpaid.id)).toEqual([]);
        });

        it('pays a refund once even when the provider paid it and the answer was lost', async () => {
            const [owner, guest] = [await account('owner'), await account('guest')];
            const stay = await book(
                guest,
                await listing(owner, await property(owner), shortTerm('instant')),
                '2030-03-01',
                '2030-03-03',
            );
            await system.outbox.drain();
            const startedAt = clock.time;

            system.payments.lostAnswersLeft = 1;
            await call('post', `/bookings/${stay.id}/cancel`, guest);
            await system.outbox.drain();
            clock.time = new Date(startedAt.getTime() + 60_000);
            await system.outbox.drain();

            expect(refundsFor(stay.id)).toEqual([RUB(1_000_000)]);
            clock.time = startedAt;
        });

        it('tells an agent, not the owner, about a request for a listing the agent published', async () => {
            const [owner, director, guest] = [
                await account('owner'),
                await account('director'),
                await account('guest'),
            ];
            const propertyId = await property(owner);
            const agency = await call('post', '/agencies', director, { name: 'Keys' });
            await call('post', '/mandates', owner, {
                propertyId,
                agencyId: agency.id,
                offerTypes: ['short_term_rent'],
                validUntil: '2032-01-01',
            });
            const listingId = await listing(director, propertyId, shortTerm('request'));

            const stay = await book(guest, listingId, '2031-06-10', '2031-06-15');
            await system.outbox.drain();

            expect(toldAbout(stay.id, director)).toEqual(['booking_requested']);
            expect(toldAbout(stay.id, owner)).toEqual([]);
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
                    request(system.app).post(`/deals/${id}/sign`).set('Authorization', bearer(applicant)).send(),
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
            expect((await close(owner, deal.id, buyer)).status).toBe('closed');
            expect(told()).toEqual(['deal_signed']);

            clock.time = new Date(startedAt.getTime() + 60_000);
            await system.outbox.drain();
            await system.outbox.drain();
            expect(told()).toEqual(['deal_signed', 'deal_closed']);
            clock.time = startedAt;
        });

        const LEASE_OFFER = {
            type: 'long_term_rent',
            monthlyRent: RUB(8_000_000),
            deposit: RUB(8_000_000),
            minTermMonths: 6,
        };
        /** A property offered both for a lease and by the night, and a lease deal with agreed terms. */
        const leaseCase = async (startDate = '2030-04-01') => {
            const [owner, guest, tenant] = [await account('owner'), await account('guest'), await account('tenant')];
            const propertyId = await property(owner);
            const leaseListing = await listing(owner, propertyId, LEASE_OFFER);
            const rentId = await listing(owner, propertyId, shortTerm('instant'));
            const deal = await call('post', '/deals', tenant, {
                listingId: leaseListing,
                lease: { startDate, months: 12 },
            });
            await call('post', `/deals/${deal.id}/agree`, owner);
            const dealNow = () => call('get', `/deals/${deal.id}`, tenant);
            const told = () =>
                system.notifier.sent.filter((sent) => sent.subject === deal.id).map((sent) => sent.template);
            return { owner, guest, tenant, propertyId, leaseListing, rentId, dealId: deal.id as string, dealNow, told };
        };
        const statusOf = async (listingId: string) => (await call('get', `/listings/${listingId}`)).status;

        it('refuses a lease that is too short for the listing', async () => {
            const [owner, tenant] = [await account('owner'), await account('tenant')];
            const leaseListing = await listing(owner, await property(owner), LEASE_OFFER);

            const tooShort = await call(
                'post',
                '/deals',
                tenant,
                { listingId: leaseListing, lease: { startDate: '2030-04-01', months: 3 } },
                400,
            );

            expect(tooShort.error.code).toBe('lease_too_short');
        });

        it('signs a lease in two steps: the deal waits until the dates of its term are reserved', async () => {
            const { owner, guest, tenant, leaseListing, rentId, dealId, dealNow, told } = await leaseCase();
            await system.outbox.drain();

            const answer = await call('post', `/deals/${dealId}/sign`, tenant);

            // The request has committed, and nothing else has happened yet.
            expect(answer.status).toBe('signing');
            expect([await statusOf(leaseListing), await statusOf(rentId)]).toEqual(['published', 'published']);
            await call('post', `/deals/${dealId}/close`, owner, undefined, 409);

            await system.outbox.drain();

            expect((await dealNow()).status).toBe('signed');
            expect([await statusOf(leaseListing), await statusOf(rentId)]).toEqual(['closed', 'suspended']);
            expect(told()).toEqual(['deal_signed']);
            // The lease term is busy in search too: the listing would not match even if it were resumed.
            await call('post', `/listings/${rentId}/publish`, owner);
            const duringLease = await call(
                'get',
                '/listings?limit=100&available_from=2030-06-01&available_to=2030-06-05',
            );
            expect(duringLease.items.map((item: { id: string }) => item.id)).not.toContain(rentId);
            const refused = await book(guest, rentId, '2030-05-01', '2030-05-05', 409);
            expect(refused.error.code).toBe('dates_unavailable');
        });

        it('takes a lease back to agreed terms when a guest holds dates inside its term', async () => {
            const { guest, tenant, leaseListing, rentId, dealId, dealNow, told } = await leaseCase();
            const stay = await book(guest, rentId, '2030-04-10', '2030-04-14');
            await system.outbox.drain();

            expect((await call('post', `/deals/${dealId}/sign`, tenant)).status).toBe('signing');
            await system.outbox.drain();

            // Not an error of the request: it had succeeded. The deal itself tells what happened.
            expect(await dealNow()).toMatchObject({ status: 'terms_agreed', signingFailure: 'dates_unavailable' });
            expect([await statusOf(leaseListing), await statusOf(rentId)]).toEqual(['published', 'published']);
            expect(told()).toEqual(['deal_signing_failed']);
            expect((await call('get', `/bookings/${stay.id}`, guest)).status).toBe('confirmed');

            await call('post', `/bookings/${stay.id}/cancel`, guest);
            await call('post', `/deals/${dealId}/sign`, tenant);
            await system.outbox.drain();

            expect(await dealNow()).toMatchObject({ status: 'signed', signingFailure: null });
            expect(told()).toEqual(['deal_signing_failed', 'deal_signed']);
        });

        it('keeps the listing for the lease that is being signed', async () => {
            const { owner, tenant, leaseListing, dealId } = await leaseCase();
            const rival = await account('rival');
            const rivalDeal = await call('post', '/deals', rival, {
                listingId: leaseListing,
                lease: { startDate: '2031-06-01', months: 12 },
            });
            await call('post', `/deals/${rivalDeal.id}/agree`, owner);

            await call('post', `/deals/${dealId}/sign`, tenant);
            const refused = await call('post', `/deals/${rivalDeal.id}/sign`, rival, undefined, 409);

            expect(refused.error.code).toBe('listing_taken');
            await system.outbox.drain();
        });

        it('does not let the answer to an earlier attempt decide a later one', async () => {
            const { guest, tenant, rentId, dealId, dealNow } = await leaseCase('2030-11-01');
            const stay = await book(guest, rentId, '2030-11-10', '2030-11-14');
            await system.outbox.drain();
            const startedAt = clock.time;

            // The first attempt: the dates are refused, but the refusal is not delivered yet.
            await call('post', `/deals/${dealId}/sign`, tenant);
            await system.outbox.drain(1);
            expect((await dealNow()).status).toBe('signing');

            // The deal gives the first attempt up, the guest leaves, the tenant signs again.
            clock.time = new Date(startedAt.getTime() + 10 * 60_000);
            await system.deal.giveUpStuckSignings();
            await call('post', `/bookings/${stay.id}/cancel`, guest);
            await call('post', `/deals/${dealId}/sign`, tenant);
            expect(await dealNow()).toMatchObject({ status: 'signing', signingAttempt: 2 });

            // Everything arrives now, the refusal of the first attempt first.
            await system.outbox.drain();

            expect(await dealNow()).toMatchObject({ status: 'signed', signingFailure: null });
            const refused = await book(guest, rentId, '2030-12-01', '2030-12-05', 409);
            expect(refused.error.code).toBe('listing_not_bookable');
            clock.time = startedAt;
        });

        it('gives a lease up when nobody answers in time, and releases the dates reserved too late', async () => {
            const { guest, tenant, rentId, dealId, dealNow, told } = await leaseCase('2030-09-01');
            await system.outbox.drain();
            const startedAt = clock.time;

            await call('post', `/deals/${dealId}/sign`, tenant);
            // The answer of the booking context is not delivered: the outbox is not drained.
            clock.time = new Date(startedAt.getTime() + 9 * 60_000);
            expect(await system.deal.giveUpStuckSignings()).toBe(0);
            clock.time = new Date(startedAt.getTime() + 10 * 60_000);
            expect(await system.deal.giveUpStuckSignings()).toBe(1);
            expect(await dealNow()).toMatchObject({ status: 'terms_agreed', signingFailure: 'timeout' });

            // Now everything that was waiting is delivered at once: the late reservation, then
            // its confirmation to a deal that no longer waits. The dates must end up free.
            await system.outbox.drain();
            await system.outbox.drain();

            expect((await dealNow()).status).toBe('terms_agreed');
            expect(told()).toEqual(['deal_signing_failed']);
            const stay = await book(guest, rentId, '2030-10-01', '2030-10-05');
            expect(stay.status).toBe('confirmed');
            clock.time = startedAt;
        });
    });
}

scenarios('memory', async () => inMemoryPersistence());

scenarios(
    'postgres',
    async () => {
        await (await connectTestDatabase(postgresSchemas)).close();
        return postgresPersistence(TEST_DATABASE_URL!);
    },
    !!TEST_DATABASE_URL,
);
