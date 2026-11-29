import { describe, expect, it } from 'vitest';
import { AggregateRoot, type Snapshot } from '../../kernel/aggregate_root.ts';
import { InMemoryDatabase } from './in_memory.ts';

class Note extends AggregateRoot<string> {
    constructor(id: string, version = 0) {
        super(id, version);
    }

    toSnapshot(): Snapshot {
        return { id: this.id, version: this.version };
    }
}

function setup() {
    const db = new InMemoryDatabase();
    const first = db.store<Snapshot>();
    const second = db.store<Snapshot>();
    const save = (store: typeof first, id: string) => {
        const note = new Note(id);
        store.save(note, note.toSnapshot());
    };
    return { db, first, second, save };
}

describe('in-memory database', () => {
    it('keeps what a successful transaction saved', async () => {
        const { db, first, save } = setup();

        await db.run(async () => save(first, 'a'));

        expect(first.get('a')).toEqual({ id: 'a', version: 1 });
    });

    it('rolls every store back when the transaction fails', async () => {
        const { db, first, second, save } = setup();
        await db.run(async () => save(first, 'kept'));

        const failed = db.run(async () => {
            save(first, 'a');
            save(second, 'b');
            throw new Error('boom');
        });

        await expect(failed).rejects.toThrow('boom');
        expect(first.get('a')).toBeNull();
        expect(second.get('b')).toBeNull();
        expect(first.get('kept')).not.toBeNull();
    });

    it('joins a nested run to the outer transaction', async () => {
        const { db, first, save } = setup();

        const failed = db.run(async () => {
            await db.run(async () => save(first, 'inner'));
            throw new Error('boom');
        });

        await expect(failed).rejects.toThrow('boom');
        expect(first.get('inner')).toBeNull();
    });

    it('runs transactions one at a time', async () => {
        const { db, first, save } = setup();
        const order: string[] = [];

        const slow = db.run(async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
            order.push('slow');
            throw new Error('boom');
        });
        const fast = db.run(async () => {
            order.push('fast');
            save(first, 'fast');
        });

        await expect(slow).rejects.toThrow('boom');
        await fast;
        expect(order).toEqual(['slow', 'fast']);
        expect(first.get('fast')).not.toBeNull();
    });
});
