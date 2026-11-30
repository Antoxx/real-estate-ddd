import type { AccountId } from '../kernel/ids.ts';

export type SentNotification = {
    recipientId: AccountId;
    template: string;
    subject: string;
    idempotencyKey: string;
};

/**
 * Stands in for a mail or push provider: remembers what was sent. Like a real provider that
 * takes an idempotency key, it accepts a repeat without sending it again. Tests may make it fail.
 */
export class FakeNotifier {
    readonly sent: SentNotification[] = [];

    /** How many of the next sends are refused before anything is sent, to see the retries of the outbox. */
    failuresLeft = 0;

    /**
     * How many of the next sends are accepted and then reported as failed: the provider got the
     * notification, but its answer was lost on the way back. The caller will try again.
     */
    lostAnswersLeft = 0;

    /** How many repeats were recognized by their key and not sent again. */
    repeatsIgnored = 0;

    /** Records the notification instead of sending it; see the counters above for how it may misbehave. */
    async send(notification: SentNotification): Promise<void> {
        if (this.failuresLeft > 0) {
            this.failuresLeft -= 1;
            throw new Error('The notification provider is unavailable');
        }
        if (this.sent.some((sent) => sent.idempotencyKey === notification.idempotencyKey)) {
            this.repeatsIgnored += 1;
        } else {
            this.sent.push(notification);
        }
        if (this.lostAnswersLeft > 0) {
            this.lostAnswersLeft -= 1;
            throw new Error('The answer of the notification provider was lost');
        }
    }
}
