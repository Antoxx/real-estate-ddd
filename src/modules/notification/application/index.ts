import type { NotificationContext } from './ports.ts';
import { notifyAccount, notifyHost } from './use_cases/notify.ts';

/** Binds every use case of the context to its ports. */
export const notificationUseCases = (ctx: NotificationContext) => ({
    notifyAccount: notifyAccount(ctx),
    notifyHost: notifyHost(ctx),
});
export type NotificationUseCases = ReturnType<typeof notificationUseCases>;
