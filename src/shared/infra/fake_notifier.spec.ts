import { describe, expect, it } from 'vitest';
import { asId } from '../kernel/ids.ts';
import { FakeNotifier } from './fake_notifier.ts';

const notification = (idempotencyKey: string) => ({
    recipientId: asId<'Account'>('a1'),
    template: 'deal_signed',
    subject: 'd1',
    idempotencyKey,
});

describe('fake notifier', () => {
    it('sends a notification once per idempotency key', async () => {
        const notifier = new FakeNotifier();

        await notifier.send(notification('k1'));
        await notifier.send(notification('k1'));
        await notifier.send(notification('k2'));

        expect(notifier.sent.map((sent) => sent.idempotencyKey)).toEqual(['k1', 'k2']);
        expect(notifier.repeatsIgnored).toBe(1);
    });

    it('may refuse before sending, and may accept and lose the answer', async () => {
        const notifier = new FakeNotifier();
        notifier.failuresLeft = 1;
        await expect(notifier.send(notification('k1'))).rejects.toThrow(/unavailable/);
        expect(notifier.sent).toEqual([]);

        notifier.lostAnswersLeft = 1;
        await expect(notifier.send(notification('k1'))).rejects.toThrow(/lost/);
        expect(notifier.sent).toHaveLength(1);
    });
});
