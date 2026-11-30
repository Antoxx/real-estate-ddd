import type { InMemoryDatabase } from '../persistence/in_memory.ts';
import type { OutboxMessage, OutboxStore } from './outbox.ts';

type Row = OutboxMessage & {
    order: number;
    status: 'pending' | 'done' | 'dead';
    nextAttemptAt: string;
    processedAt: string | null;
    lastError: string | null;
};

/** The outbox in memory. Its table takes part in the transactions of the database, so it rolls back with them. */
export function inMemoryOutbox(db: InMemoryDatabase): OutboxStore {
    const rows = db.table<Row>();
    let sequence = 0;
    const update = (id: string, change: Partial<Row>) => {
        const [row] = rows.find((candidate) => candidate.id === id);
        if (row) {
            rows.put({ ...row, ...change });
        }
    };

    return {
        add: async (messages, now) => {
            for (const message of messages) {
                sequence += 1;
                rows.put({
                    ...message,
                    id: String(sequence),
                    order: sequence,
                    attempts: 0,
                    status: 'pending',
                    nextAttemptAt: now.toISOString(),
                    processedAt: null,
                    lastError: null,
                });
            }
        },
        takeNext: async (now) => {
            const [next] = rows
                .find((row) => row.status === 'pending' && row.nextAttemptAt <= now.toISOString())
                .sort((a, b) => a.order - b.order);
            if (!next) {
                return null;
            }
            const { id, subscriber, event, requestId, attempts } = next;
            return { id, subscriber, event, requestId, attempts };
        },
        markDone: async (id, now) => update(id, { status: 'done', processedAt: now.toISOString() }),
        markFailed: async (id, error, retryAt) => {
            const [row] = rows.find((candidate) => candidate.id === id);
            update(id, {
                attempts: (row?.attempts ?? 0) + 1,
                lastError: error,
                status: retryAt ? 'pending' : 'dead',
                nextAttemptAt: retryAt?.toISOString() ?? row?.nextAttemptAt,
            });
        },
        purgeDone: async (before, limit) => {
            const old = rows
                .find(
                    (row) =>
                        row.status === 'done' && row.processedAt !== null && row.processedAt < before.toISOString(),
                )
                .sort((a, b) => a.order - b.order)
                .slice(0, limit);
            old.forEach((row) => rows.remove(row.id));
            return old.length;
        },
        stats: async () => {
            const count = (status: Row['status']) => rows.find((row) => row.status === status).length;
            return { pending: count('pending'), done: count('done'), dead: count('dead') };
        },
    };
}
