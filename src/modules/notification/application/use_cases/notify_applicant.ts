import type { AccountId } from '../../../../shared/kernel/ids.ts';
import type { Notification, NotificationContext } from '../ports.ts';

/**
 * Tells the applicant how their deal moves on. It runs after the deal has committed and may run
 * again after a failure, so the applicant may hear the same news twice; never before it is true.
 */
export const notifyApplicant =
    (ctx: NotificationContext) =>
    (input: { applicantId: AccountId; dealId: string; template: Notification['template'] }): Promise<void> =>
        ctx.notifier.send({ recipientId: input.applicantId, template: input.template, subject: input.dealId });
