import type { ListingId } from '../../../../shared/kernel/ids.ts';
import type { Notification, NotificationContext } from '../ports.ts';

/**
 * Both run after the cause has committed and may run again after a failure, even after the
 * provider has accepted the notification. The idempotency key lets the provider tell a repeat
 * from news, so a person hears each thing once, and never before it is true.
 */

/** Tells an account that is named in the event itself: the applicant of a deal, the guest of a stay. */
export const notifyAccount =
    (ctx: NotificationContext) =>
    (notification: Notification): Promise<void> =>
        ctx.notifier.send(notification);

/** Tells the host of a listing. A listing that is gone has nobody to tell. */
export const notifyHost =
    (ctx: NotificationContext) =>
    async (input: { listingId: ListingId } & Omit<Notification, 'recipientId'>): Promise<void> => {
        const { listingId, ...message } = input;
        const hostId = await ctx.hosts.findHost(listingId);
        if (hostId) {
            await ctx.notifier.send({ ...message, recipientId: hostId });
        }
    };
