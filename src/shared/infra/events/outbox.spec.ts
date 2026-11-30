import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { LogFields, Logger, UnitOfWork } from '../../application/ports.ts';
import { silentLogger } from '../logging/logger.ts';
import { InMemoryDatabase } from '../persistence/in_memory.ts';
import { outboxSchema, postgresOutbox } from '../persistence/postgres/outbox.ts';
import { connectTestDatabase, resetTestDatabase, TEST_DATABASE_URL } from '../persistence/postgres/testing.ts';
import { createEventBus } from './event_bus.ts';
import { inMemoryOutbox } from './in_memory_outbox.ts';
import type { OutboxStore } from './outbox.ts';
import { createOutboxRelay } from './outbox_relay.ts';

type Signed = { type: 'deal.signed'; dealId: string };
type Storage = { outbox: OutboxStore; uow: UnitOfWork; reset(): Promise<void>; close(): Promise<void> };

const signed = (dealId: string): Signed => ({ type: 'deal.signed', dealId });
const RETRY_DELAY_SEC = 30;

/** The same expectations for both outbox stores. */
function suite(name: string, connect: () => Promise<Storage>, isEnabled = true) {
    describe.skipIf(!isEnabled)(`events over ${name}`, () => {
        const clock = { time: new Date('2030-01-01T00:00:00Z'), now: () => clock.time };
        const wait = (sec: number) => {
            clock.time = new Date(clock.time.getTime() + sec * 1000);
        };
        let storage: Storage;
        let bus: ReturnType<typeof createEventBus>;
        let relay: ReturnType<typeof createOutboxRelay>;
        const publish = (...events: Signed[]) => storage.uow.run(() => bus.publish(events));

        beforeEach(async () => {
            storage ??= await connect();
            await storage.reset();
            bus = createEventBus({ outbox: storage.outbox, clock });
            relay = createOutboxRelay({
                ...storage,
                bus,
                clock,
                logger: silentLogger,
                maxAttempts: 3,
                retryDelaySec: RETRY_DELAY_SEC,
                retentionHour: 24,
            });
        });
        afterAll(() => storage?.close());

        it('calls a synchronous subscriber at once, in the order of subscription', async () => {
            const seen: string[] = [];
            bus.subscribe<Signed>('deal.signed', async (event) => void seen.push(`first:${event.dealId}`));
            bus.subscribe<Signed>('deal.signed', async (event) => void seen.push(`second:${event.dealId}`));
            bus.subscribe('deal.closed', async () => void seen.push('other'));

            await publish(signed('d1'));

            expect(seen).toEqual(['first:d1', 'second:d1']);
        });

        it('lets a synchronous subscriber refuse the operation, and then delivers nothing later', async () => {
            const later: string[] = [];
            bus.subscribe('deal.signed', async () => {
                throw new Error('dates unavailable');
            });
            bus.subscribeAsync<Signed>('mail', 'deal.signed', async (event) => void later.push(event.dealId));

            await expect(publish(signed('d1'))).rejects.toThrow('dates unavailable');

            expect(await relay.drain()).toBe(0);
            expect(later).toEqual([]);
        });

        it('calls an asynchronous subscriber only when the relay runs, once, in the order of publishing', async () => {
            const seen: string[] = [];
            bus.subscribeAsync<Signed>('mail', 'deal.signed', async (event) => void seen.push(event.dealId));

            await publish(signed('d1'), signed('d2'));
            await publish(signed('d3'));
            expect(seen).toEqual([]);

            expect(await relay.drain()).toBe(3);
            expect(seen).toEqual(['d1', 'd2', 'd3']);
            expect(await relay.drain()).toBe(0);
        });

        it('delivers nothing for an operation that was rolled back after publishing', async () => {
            const seen: string[] = [];
            bus.subscribeAsync<Signed>('mail', 'deal.signed', async (event) => void seen.push(event.dealId));

            const failed = storage.uow.run(async () => {
                await bus.publish([signed('d1')]);
                throw new Error('boom');
            });
            await expect(failed).rejects.toThrow('boom');

            expect(await relay.drain()).toBe(0);
            expect(seen).toEqual([]);
        });

        it('retries a failed delivery after a growing pause', async () => {
            const seen: string[] = [];
            let failuresLeft = 2;
            bus.subscribeAsync<Signed>('mail', 'deal.signed', async (event) => {
                if (failuresLeft > 0) {
                    failuresLeft -= 1;
                    throw new Error('provider is down');
                }
                seen.push(event.dealId);
            });
            await publish(signed('d1'));

            expect(await relay.drain()).toBe(0);
            wait(RETRY_DELAY_SEC - 1);
            expect(await relay.drain()).toBe(0);
            expect(failuresLeft).toBe(1);

            wait(1);
            expect(await relay.drain()).toBe(0);
            expect(failuresLeft).toBe(0);
            wait(2 * RETRY_DELAY_SEC - 1);
            expect(await relay.drain()).toBe(0);

            wait(1);
            expect(await relay.drain()).toBe(1);
            expect(seen).toEqual(['d1']);
            expect((await storage.outbox.stats()).dead).toBe(0);
        });

        it('names a delivery the same on every retry and differently for every event and subscriber', async () => {
            const ids: Record<string, string[]> = {};
            let failuresLeft = 1;
            const note = (label: string, id: string) => {
                ids[label] = [...(ids[label] ?? []), id];
            };
            bus.subscribeAsync<Signed>('mail', 'deal.signed', async (event, delivery) => {
                note(`mail:${event.dealId}`, delivery.id);
                if (failuresLeft > 0) {
                    failuresLeft -= 1;
                    throw new Error('provider is down');
                }
            });
            bus.subscribeAsync<Signed>('crm', 'deal.signed', async (event, delivery) =>
                note(`crm:${event.dealId}`, delivery.id),
            );
            await publish(signed('d1'), signed('d2'));

            await relay.drain();
            wait(RETRY_DELAY_SEC);
            await relay.drain();

            const [first, retried] = ids['mail:d1'] ?? [];
            expect(ids['mail:d1']).toHaveLength(2);
            expect(retried).toBe(first);
            const distinct = new Set([first, ids['mail:d2']?.[0], ids['crm:d1']?.[0], ids['crm:d2']?.[0]]);
            expect(distinct.size).toBe(4);
        });

        it('gives a message up after the last attempt and goes on with the others', async () => {
            const seen: string[] = [];
            bus.subscribeAsync<Signed>('mail', 'deal.signed', async (event) => {
                if (event.dealId === 'poison') {
                    throw new Error('cannot be processed');
                }
                seen.push(event.dealId);
            });
            await publish(signed('poison'), signed('d2'));

            for (let attempt = 0; attempt < 5; attempt += 1) {
                await relay.drain();
                wait(10 * RETRY_DELAY_SEC);
            }

            expect(seen).toEqual(['d2']);
            expect((await storage.outbox.stats()).dead).toBe(1);
        });

        it('tracks every subscriber on its own: a failure of one does not repeat the other', async () => {
            const mail: string[] = [];
            let failuresLeft = 1;
            bus.subscribeAsync<Signed>('mail', 'deal.signed', async (event) => void mail.push(event.dealId));
            bus.subscribeAsync<Signed>('crm', 'deal.signed', async () => {
                if (failuresLeft > 0) {
                    failuresLeft -= 1;
                    throw new Error('crm is down');
                }
            });
            await publish(signed('d1'));

            expect(await relay.drain()).toBe(1);
            wait(RETRY_DELAY_SEC);
            expect(await relay.drain()).toBe(1);

            expect(mail).toEqual(['d1']);
        });

        it('gives up on a message whose subscriber is no longer registered', async () => {
            bus.subscribeAsync('mail', 'deal.signed', async () => {});
            await publish(signed('d1'));
            const restarted = createEventBus({ outbox: storage.outbox, clock });
            const relayAfterRestart = createOutboxRelay({
                ...storage,
                bus: restarted,
                clock,
                logger: silentLogger,
                maxAttempts: 1,
            });

            expect(await relayAfterRestart.drain()).toBe(0);
            expect((await storage.outbox.stats()).dead).toBe(1);
        });

        it('deletes delivered messages after the retention, and never the pending or the given-up ones', async () => {
            bus.subscribeAsync<Signed>('mail', 'deal.signed', async (event) => {
                if (event.dealId === 'poison') {
                    throw new Error('cannot be processed');
                }
            });
            await publish(signed('old'), signed('poison'));
            for (let attempt = 0; attempt < 4; attempt += 1) {
                await relay.drain();
                wait(10 * RETRY_DELAY_SEC);
            }
            expect(await storage.outbox.stats()).toMatchObject({ pending: 0, done: 1, dead: 1 });

            wait(23 * 3600);
            await publish(signed('recent'));
            await relay.drain();
            await publish(signed('waiting'));
            expect(await relay.purge()).toBe(0);

            wait(3600);
            expect(await relay.purge()).toBe(1);

            expect(await storage.outbox.stats()).toMatchObject({ pending: 1, done: 1, dead: 1 });
            expect(await relay.purge()).toBe(0);
        });

        it('keeps the ids of deliveries unique after a purge', async () => {
            const ids: string[] = [];
            bus.subscribeAsync<Signed>('mail', 'deal.signed', async (_event, delivery) => void ids.push(delivery.id));
            await publish(signed('d1'));
            await relay.drain();
            wait(25 * 3600);
            expect(await relay.purge()).toBe(1);

            await publish(signed('d2'));
            await relay.drain();

            expect(new Set(ids).size).toBe(2);
        });

        it('tells how many messages wait and for how long', async () => {
            bus.subscribeAsync('mail', 'deal.signed', async () => {});
            expect(await relay.inspect()).toEqual({ pending: 0, done: 0, dead: 0, lagSec: 0 });

            await publish(signed('d1'));
            wait(40);
            await publish(signed('d2'));
            wait(5);

            expect(await relay.inspect()).toEqual({ pending: 2, done: 0, dead: 0, lagSec: 45 });
            await relay.drain();
            expect(await relay.inspect()).toEqual({ pending: 0, done: 2, dead: 0, lagSec: 0 });
        });

        it('lists what it gave up on and delivers it after it is put back', async () => {
            const seen: string[] = [];
            let isBroken = true;
            bus.subscribeAsync<Signed>('mail', 'deal.signed', async (event) => {
                if (isBroken) {
                    throw new Error('provider is down');
                }
                seen.push(event.dealId);
            });
            await publish(signed('d1'));
            for (let attempt = 0; attempt < 4; attempt += 1) {
                await relay.drain();
                wait(10 * RETRY_DELAY_SEC);
            }

            const [dead] = await relay.listDead(10);
            expect(dead).toMatchObject({
                subscriber: 'mail',
                event: signed('d1'),
                attempts: 3,
                lastError: 'provider is down',
            });

            isBroken = false;
            expect(await relay.retryDead(dead?.id ?? '')).toBe(true);
            expect(await relay.retryDead(dead?.id ?? '')).toBe(false);
            expect(await relay.retryDead('no-such-id')).toBe(false);
            expect(await relay.drain()).toBe(1);

            expect(seen).toEqual(['d1']);
            expect(await relay.listDead(10)).toEqual([]);
        });

        it('warns in the log about given-up and long-waiting messages, and is silent otherwise', async () => {
            const warnings: [string, LogFields | undefined][] = [];
            const logger: Logger = {
                ...silentLogger,
                warning: (message, fields) => void warnings.push([message, fields]),
                with: () => logger,
            };
            const watched = createOutboxRelay({ ...storage, bus, clock, logger, maxAttempts: 1, lagAlertSec: 60 });
            bus.subscribeAsync<Signed>('mail', 'deal.signed', async (event) => {
                if (event.dealId === 'poison') {
                    throw new Error('cannot be processed');
                }
            });

            await watched.watch();
            expect(warnings).toEqual([]);

            await publish(signed('poison'));
            await watched.drain();
            await publish(signed('d2'));
            wait(61);
            warnings.length = 0;
            await watched.watch();

            expect(warnings).toEqual([
                ['Outbox has given-up events', { count: 1 }],
                ['Outbox is falling behind', { count: 1, ageSec: 61 }],
            ]);
        });

        describe('versions of events', () => {
            type Renamed = { type: 'deal.renamed'; dealId: string; title?: string; label?: string; tags?: string[] };
            const seen: unknown[] = [];
            const listen = () => {
                seen.length = 0;
                bus.subscribeAsync<Renamed>('mail', 'deal.renamed', async (event) => void seen.push(event));
            };
            /** Version 2 renamed `title` to `label`; version 3 added `tags`. */
            const declareThreeVersions = () =>
                bus.declare([
                    {
                        type: 'deal.renamed',
                        version: 3,
                        upcasts: {
                            1: ({ title, ...rest }) => ({ ...rest, label: title }),
                            2: (event) => ({ ...event, tags: [] }),
                        },
                    },
                ]);
            /** Puts a message into the outbox as code of another age would have stored it. */
            const stored = (event: Renamed, eventVersion: number) =>
                storage.uow.run(() =>
                    storage.outbox.add([{ subscriber: 'mail', event, eventVersion, requestId: null }], clock.now()),
                );

            it('stores an event under the version the code records now, and delivers it as it is', async () => {
                listen();
                declareThreeVersions();
                const event: Renamed = { type: 'deal.renamed', dealId: 'd1', label: 'new', tags: ['a'] };

                await storage.uow.run(() => bus.publish([event]));
                await relay.drain();

                expect(seen).toEqual([event]);
            });

            it('brings an event stored by older code to the shape of today, step by step', async () => {
                listen();
                declareThreeVersions();
                await stored({ type: 'deal.renamed', dealId: 'd1', title: 'first' }, 1);
                await stored({ type: 'deal.renamed', dealId: 'd2', label: 'second' }, 2);

                await relay.drain();

                expect(seen).toEqual([
                    { type: 'deal.renamed', dealId: 'd1', label: 'first', tags: [] },
                    { type: 'deal.renamed', dealId: 'd2', label: 'second', tags: [] },
                ]);
            });

            it('treats an event type that was never declared as having one shape', async () => {
                listen();
                await stored({ type: 'deal.renamed', dealId: 'd1', title: 'only' }, 1);

                await relay.drain();

                expect(seen).toEqual([{ type: 'deal.renamed', dealId: 'd1', title: 'only' }]);
            });

            it('does not guess at an event stored by newer code: it is given up on, and says why', async () => {
                listen();
                declareThreeVersions();
                await stored({ type: 'deal.renamed', dealId: 'd1' }, 4);

                for (let attempt = 0; attempt < 4; attempt += 1) {
                    await relay.drain();
                    wait(10 * RETRY_DELAY_SEC);
                }

                expect(seen).toEqual([]);
                expect(await relay.listDead(10)).toMatchObject([
                    { eventVersion: 4, lastError: 'deal.renamed of version 4 is newer than this code knows (3)' },
                ]);
            });

            it('refuses a history with a gap, a history declared twice, and a version that is not one', () => {
                const step = (event: Record<string, unknown>) => event;

                expect(() => bus.declare([{ type: 'a', version: 3, upcasts: { 1: step } }])).toThrow(
                    /no step from version 2 to 3/,
                );
                expect(() => bus.declare([{ type: 'b', version: 2 }])).toThrow(/no step from version 1 to 2/);
                expect(() => bus.declare([{ type: 'c', version: 0 }])).toThrow(/whole number, 1 or more/);
                bus.declare([{ type: 'd', version: 1 }]);
                expect(() => bus.declare([{ type: 'd', version: 1 }])).toThrow(/already declared/);
            });
        });

        it('refuses a second handler under the same subscriber name', () => {
            bus.subscribeAsync('mail', 'deal.signed', async () => {});

            expect(() => bus.subscribeAsync('mail', 'deal.signed', async () => {})).toThrow(/already registered/);
        });
    });
}

suite('memory', async () => {
    let db = new InMemoryDatabase();
    const storage: Storage = {
        outbox: inMemoryOutbox(db),
        uow: db,
        reset: async () => {
            db = new InMemoryDatabase();
            storage.outbox = inMemoryOutbox(db);
            storage.uow = db;
        },
        close: async () => {},
    };
    return storage;
});

suite(
    'postgres',
    async () => {
        const pg = await connectTestDatabase([outboxSchema]);
        return {
            outbox: postgresOutbox(pg),
            uow: pg,
            reset: () => resetTestDatabase(pg, [outboxSchema]),
            close: () => pg.close(),
        };
    },
    !!TEST_DATABASE_URL,
);
