import type { AccountId } from '../kernel/ids.ts';

export type SentNotification = {
    recipientId: AccountId;
    template: string;
    subject: string;
};

/** Stands in for a mail or push provider: remembers what was sent. Tests may make it fail. */
export class FakeNotifier {
    readonly sent: SentNotification[] = [];

    /** How many of the next sends fail, to see the retries of the outbox. */
    failuresLeft = 0;

    /** Records the notification instead of sending it, or fails while failures are left. */
    async send(notification: SentNotification): Promise<void> {
        if (this.failuresLeft > 0) {
            this.failuresLeft -= 1;
            throw new Error('The notification provider is unavailable');
        }
        this.sent.push(notification);
    }
}
