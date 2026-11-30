import type { AccountId, ListingId } from '../../../shared/kernel/ids.ts';

export type Template =
    | 'deal_signed'
    | 'deal_signing_failed'
    | 'deal_closing_failed'
    | 'deal_closed'
    | 'booking_requested'
    | 'booking_confirmed'
    | 'booking_payment_failed'
    | 'booking_rejected'
    | 'booking_expired'
    | 'booking_cancelled_by_guest'
    | 'booking_cancelled_by_host'
    | 'booking_cancelled_property_sold';

/** What is told to an account. The wording belongs to whoever delivers it. */
export type Notification = {
    recipientId: AccountId;
    template: Template;
    /** What the notification is about: the id of the deal or of the booking. */
    subject: string;
    /**
     * The same for every attempt to send this very notification, different for any other one.
     * A delivery may be repeated after the provider has already accepted it.
     */
    idempotencyKey: string;
};

/**
 * A channel to a person: a letter, a push, a message. It may be slow and it may fail.
 * An implementation must send a notification once per `idempotencyKey`, whatever number of
 * times it is asked: either the provider takes the key, or the adapter remembers the keys itself.
 */
export type Notifier = {
    send(notification: Notification): Promise<void>;
};

/** Who stands behind a listing for its guests: the account that offered it, the owner or an agent. */
export type HostDirectory = {
    findHost(listingId: ListingId): Promise<AccountId | null>;
};

export type NotificationContext = {
    notifier: Notifier;
    hosts: HostDirectory;
};
