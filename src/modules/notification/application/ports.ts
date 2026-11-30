import type { AccountId } from '../../../shared/kernel/ids.ts';

/** What is told to an account. The wording belongs to whoever delivers it. */
export type Notification = {
    recipientId: AccountId;
    template: 'deal_signed' | 'deal_signing_failed' | 'deal_closed';
    /** What the notification is about: the id of the deal. */
    subject: string;
};

/** A channel to a person: a letter, a push, a message. It may be slow and it may fail. */
export type Notifier = {
    send(notification: Notification): Promise<void>;
};

export type NotificationContext = {
    notifier: Notifier;
};
