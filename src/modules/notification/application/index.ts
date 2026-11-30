import type { NotificationContext } from './ports.ts';
import { notifyApplicant } from './use_cases/notify_applicant.ts';

/** Binds every use case of the context to its ports. */
export const notificationUseCases = (ctx: NotificationContext) => ({
    notifyApplicant: notifyApplicant(ctx),
});
export type NotificationUseCases = ReturnType<typeof notificationUseCases>;
