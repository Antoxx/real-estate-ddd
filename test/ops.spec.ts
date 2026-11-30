import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/main/composition_root.ts';
import { inMemoryPersistence } from '../src/main/persistence.ts';
import { silentLogger } from '../src/shared/infra/logging/logger.ts';

const TOKEN = 'an-operators-secret-token';

function setup(opsToken?: string) {
    const clock = { time: new Date('2030-01-01T00:00:00Z'), now: () => clock.time };
    const system = buildApp({
        persistence: inMemoryPersistence(),
        holdTtlHour: 24,
        clock,
        logger: silentLogger,
        outboxRetryDelaySec: 30,
        passwordHashCost: 10,
        opsToken,
    });
    const ops = (method: 'get' | 'post', path: string, token: string | null = TOKEN) => {
        const pending = request(system.app)[method](path);
        return token === null ? pending : pending.set('X-Ops-Token', token);
    };
    return { system, clock, ops };
}

/** A purchase closed while the notification provider is down: its notifications end up given up on. */
async function closeDealWithBrokenProvider({ system, clock }: ReturnType<typeof setup>) {
    const tokens = new Map<string, string>();
    const call = async (path: string, as: string | undefined, body?: object) => {
        const pending = request(system.app).post(path);
        const response = await (as ? pending.set('Authorization', `Bearer ${tokens.get(as)}`) : pending).send(body);
        return response.body;
    };
    const account = async (accountName: string): Promise<string> => {
        const credentials = { email: `${accountName}@ops.test`, password: 'correct horse battery' };
        const { id } = await call('/accounts', undefined, { name: accountName, ...credentials });
        tokens.set(id, (await call('/sessions', undefined, credentials)).token);
        return id;
    };
    const owner = await account('owner');
    const buyer = await account('buyer');
    const property = await call('/properties', owner, {
        address: { country: 'RU', city: 'Moscow', street: 'Tverskaya', building: '1' },
        details: { kind: 'apartment', areaM2: 54, rooms: 2, floor: 3, totalFloors: 9 },
    });
    const listing = await call('/listings', owner, {
        propertyId: property.id,
        offer: { type: 'sale', price: { amount: 1000, currency: 'RUB' } },
    });
    await call(`/listings/${listing.id}/publish`, owner);
    const deal = await call('/deals', buyer, { listingId: listing.id });
    await call(`/deals/${deal.id}/agree`, owner);

    system.notifier.failuresLeft = 100;
    await call(`/deals/${deal.id}/sign`, buyer);
    for (let attempt = 0; attempt < 6; attempt += 1) {
        await system.outbox.drain();
        clock.time = new Date(clock.time.getTime() + 10 * 60_000);
    }
    system.notifier.failuresLeft = 0;
    return deal.id as string;
}

describe('operator routes', () => {
    it('do not exist when no token is configured', async () => {
        const { ops } = setup(undefined);

        expect((await ops('get', '/ops/outbox')).status).toBe(404);
    });

    it('answer only to the configured token', async () => {
        const { ops } = setup(TOKEN);

        expect((await ops('get', '/ops/outbox', null)).status).toBe(401);
        expect((await ops('get', '/ops/outbox', 'a-wrong-secret-token-xxxx')).status).toBe(401);
        expect((await ops('get', '/ops/outbox', `${TOKEN}x`)).status).toBe(401);
        expect((await ops('post', '/ops/outbox/dead/1/retry', null)).status).toBe(401);
        expect((await ops('get', '/ops/outbox')).status).toBe(200);
    });

    it('show the size of the outbox', async () => {
        const { ops } = setup(TOKEN);

        expect((await ops('get', '/ops/outbox')).body).toEqual({ pending: 0, done: 0, dead: 0, lagSec: 0 });
    });

    it('show what was given up on and put it back to be delivered', async () => {
        const context = setup(TOKEN);
        const { system, ops } = context;
        const dealId = await closeDealWithBrokenProvider(context);

        expect((await ops('get', '/ops/outbox')).body).toMatchObject({ dead: 1 });
        const dead = (await ops('get', '/ops/outbox/dead')).body;
        expect(dead).toMatchObject([
            {
                subscriber: 'notification',
                event: { type: 'deal.signed', dealId },
                lastError: 'The notification provider is unavailable',
            },
        ]);

        const retried = await ops('post', `/ops/outbox/dead/${dead[0].id}/retry`);
        expect(retried.body).toEqual({ id: dead[0].id, status: 'pending' });
        expect((await ops('post', `/ops/outbox/dead/${dead[0].id}/retry`)).status).toBe(404);
        await system.outbox.drain();

        expect(system.notifier.sent.map((sent) => sent.template)).toEqual(['deal_signed']);
        expect((await ops('get', '/ops/outbox')).body).toMatchObject({ dead: 0, pending: 0 });
    });

    it('rebuild the search read model and tell what it holds now', async () => {
        const context = setup(TOKEN);
        const { ops } = context;
        await closeDealWithBrokenProvider(context);

        expect((await ops('post', '/ops/search/rebuild', null)).status).toBe(401);
        const rebuilt = await ops('post', '/ops/search/rebuild');

        // The deal is signed, not closed: its listing is still published, and nobody booked anything.
        expect(rebuilt.status).toBe(200);
        expect(rebuilt.body).toEqual({ listings: 1, busyDates: 0 });
    });

    it('refuse a page of given-up events that is too large', async () => {
        const { ops } = setup(TOKEN);

        expect((await ops('get', '/ops/outbox/dead?limit=1000')).status).toBe(400);
    });
});
