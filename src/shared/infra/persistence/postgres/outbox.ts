import { sql } from 'kysely';
import type { OutboxStore } from '../../events/outbox.ts';
import type { DomainEvent } from '../../../kernel/domain_event.ts';
import type { PostgresContext } from './database.ts';

const TABLE = 'outbox_messages';

/** The outbox in PostgreSQL. Every query goes through `pg.db`, so it joins the open transaction. */
export function postgresOutbox(pg: PostgresContext): OutboxStore {
    return {
        add: async (messages, now) => {
            await pg.db
                .insertInto(TABLE)
                .values(
                    messages.map((message) => ({
                        subscriber: message.subscriber,
                        type: message.event.type,
                        payload: sql`${JSON.stringify(message.event)}::jsonb`,
                        request_id: message.requestId,
                        next_attempt_at: now,
                        created_at: now,
                    })),
                )
                .execute();
        },
        takeNext: async (now) => {
            // SKIP LOCKED: a second relay takes the next message instead of waiting for this one.
            const row = await pg.db
                .selectFrom(TABLE)
                .select(['id', 'subscriber', 'payload', 'request_id', 'attempts'])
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
                    requestId: row.request_id,
                    attempts: row.attempts,
                }) ??
                null
            );
        },
        markDone: async (id, now) => {
            await pg.db.updateTable(TABLE).set({ status: 'done', processed_at: now }).where('id', '=', id).execute();
        },
        markFailed: async (id, error, retryAt) => {
            await pg.db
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
            const batch = pg.db
                .selectFrom(TABLE)
                .select('id')
                .where('status', '=', 'done')
                .where('processed_at', '<', before)
                .orderBy('id')
                .limit(limit);
            const result = await pg.db.deleteFrom(TABLE).where('id', 'in', batch).executeTakeFirst();
            return Number(result.numDeletedRows);
        },
        stats: async () => {
            const rows = await pg.db
                .selectFrom(TABLE)
                .select(['status', sql<string>`count(*)`.as('total')])
                .groupBy('status')
                .execute();
            const count = (status: string) => Number(rows.find((row) => row.status === status)?.total ?? 0);
            return { pending: count('pending'), done: count('done'), dead: count('dead') };
        },
    };
}
