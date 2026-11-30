import { sql, type Generated } from 'kysely';
import type { OutboxStore } from '../../events/outbox.ts';
import type { DomainEvent } from '../../../kernel/domain_event.ts';
import type { PostgresContext } from './database.ts';
import { statements, type ModuleSchema } from './schema.ts';

const TABLE = 'outbox_messages';

type OutboxTables = {
    /** Events that wait for their asynchronous subscribers, one row per subscriber. */
    outbox_messages: {
        id: Generated<string>;
        subscriber: string;
        type: string;
        payload: unknown;
        event_version: Generated<number>;
        request_id: string | null;
        status: Generated<string>;
        attempts: Generated<number>;
        next_attempt_at: Date;
        created_at: Date;
        processed_at: Date | null;
        last_error: string | null;
    };
};

/** The outbox is not a business module, but it owns a table like one and migrates it the same way. */
export const outboxSchema: ModuleSchema = {
    module: 'outbox',
    tables: ['outbox_messages'],
    migrations: [
        {
            name: '001_messages',
            up: statements(
                `create table outbox_messages (
           id bigserial primary key,
           subscriber text not null,
           type text not null,
           payload jsonb not null,
           request_id text,
           status text not null default 'pending',
           attempts integer not null default 0,
           next_attempt_at timestamptz not null,
           created_at timestamptz not null,
           processed_at timestamptz,
           last_error text
         )`,
                // The relay only ever looks at what is still pending.
                `create index outbox_pending on outbox_messages (id) where status = 'pending'`,
            ),
        },
        {
            name: '002_event_version',
            // What is already waiting was stored before shapes were numbered: it counts as version 1.
            up: statements('alter table outbox_messages add column event_version integer not null default 1'),
        },
    ],
};

/** The outbox in PostgreSQL. Every query goes through `pg.db`, so it joins the open transaction. */
export function postgresOutbox(pg: PostgresContext): OutboxStore {
    const db = () => pg.tables<OutboxTables>();
    return {
        add: async (messages, now) => {
            await db()
                .insertInto(TABLE)
                .values(
                    messages.map((message) => ({
                        subscriber: message.subscriber,
                        type: message.event.type,
                        payload: sql`${JSON.stringify(message.event)}::jsonb`,
                        event_version: message.eventVersion,
                        request_id: message.requestId,
                        next_attempt_at: now,
                        created_at: now,
                    })),
                )
                .execute();
        },
        takeNext: async (now) => {
            // SKIP LOCKED: a second relay takes the next message instead of waiting for this one.
            const row = await db()
                .selectFrom(TABLE)
                .select(['id', 'subscriber', 'payload', 'event_version', 'request_id', 'attempts'])
                .where('status', '=', 'pending')
                .where('next_attempt_at', '<=', now)
                .orderBy('id')
                .limit(1)
                .forUpdate()
                .skipLocked()
                .executeTakeFirst();
            return (
                (row && {
                    id: row.id,
                    subscriber: row.subscriber,
                    event: row.payload as DomainEvent,
                    eventVersion: row.event_version,
                    requestId: row.request_id,
                    attempts: row.attempts,
                }) ??
                null
            );
        },
        markDone: async (id, now) => {
            await db().updateTable(TABLE).set({ status: 'done', processed_at: now }).where('id', '=', id).execute();
        },
        markFailed: async (id, error, retryAt) => {
            await db()
                .updateTable(TABLE)
                .set((eb) => ({
                    attempts: eb('attempts', '+', 1),
                    last_error: error,
                    status: retryAt ? 'pending' : 'dead',
                    ...(retryAt ? { next_attempt_at: retryAt } : {}),
                }))
                .where('id', '=', id)
                .execute();
        },
        purgeDone: async (before, limit) => {
            // In batches: one huge delete would hold its locks for as long as it runs.
            const batch = db()
                .selectFrom(TABLE)
                .select('id')
                .where('status', '=', 'done')
                .where('processed_at', '<', before)
                .orderBy('id')
                .limit(limit);
            const result = await db().deleteFrom(TABLE).where('id', 'in', batch).executeTakeFirst();
            return Number(result.numDeletedRows);
        },
        stats: async () => {
            const rows = await db()
                .selectFrom(TABLE)
                .select(['status', sql<string>`count(*)`.as('total'), sql<Date | null>`min(created_at)`.as('oldest')])
                .groupBy('status')
                .execute();
            const of = (status: string) => rows.find((row) => row.status === status);
            return {
                pending: Number(of('pending')?.total ?? 0),
                done: Number(of('done')?.total ?? 0),
                dead: Number(of('dead')?.total ?? 0),
                oldestPendingAt: of('pending')?.oldest ?? null,
            };
        },
        listDead: async (limit) => {
            const rows = await db()
                .selectFrom(TABLE)
                .select([
                    'id',
                    'subscriber',
                    'payload',
                    'event_version',
                    'request_id',
                    'attempts',
                    'last_error',
                    'created_at',
                ])
                .where('status', '=', 'dead')
                .orderBy('id')
                .limit(limit)
                .execute();
            return rows.map((row) => ({
                id: row.id,
                subscriber: row.subscriber,
                event: row.payload as DomainEvent,
                eventVersion: row.event_version,
                requestId: row.request_id,
                attempts: row.attempts,
                lastError: row.last_error,
                createdAt: row.created_at,
            }));
        },
        requeue: async (id, now) => {
            // An id that is not a number cannot be a row; PostgreSQL would refuse the comparison.
            if (!/^\d+$/.test(id)) {
                return false;
            }
            const result = await db()
                .updateTable(TABLE)
                .set({ status: 'pending', attempts: 0, next_attempt_at: now })
                .where('id', '=', id)
                .where('status', '=', 'dead')
                .executeTakeFirst();
            return result.numUpdatedRows === 1n;
        },
    };
}
