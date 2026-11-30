import type { InMemoryDatabase } from '../persistence/in_memory.ts';
import type { OutboxMessage, OutboxStore } from './outbox.ts';

type Row = OutboxMessage & {
    order: number;
    status: 'pending' | 'done' | 'dead';
    nextAttemptAt: string;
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
        markDone: async (id) => update(id, { status: 'done' }),
        markFailed: async (id, error, retryAt) => {
            const [row] = rows.find((candidate) => candidate.id === id);
            update(id, {
                attempts: (row?.attempts ?? 0) + 1,
                lastError: error,
                status: retryAt ? 'pending' : 'dead',
                nextAttemptAt: retryAt?.toISOString() ?? row?.nextAttemptAt,
            });
        },
        countDead: async () => rows.find((row) => row.status === 'dead').length,
    };
}
