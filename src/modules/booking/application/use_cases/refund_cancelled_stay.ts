import type { AccountId, BookingId } from '../../../../shared/kernel/ids.ts';
import type { Money } from '../../../../shared/kernel/money.ts';
import type { BookingContext } from '../ports.ts';

/**
 * Pays back what a cancelled stay owes to its guest. The amount was decided by the cancellation
 * policy when the stay was cancelled; here it is only paid. It runs after the cancellation has
 * committed and may run again, so the payment provider gets an idempotency key.
 */
export const refundCancelledStay =
    (ctx: BookingContext) =>
    async (input: {
        bookingId: BookingId;
        guestId: AccountId;
        amount: Money;
        idempotencyKey: string;
    }): Promise<void> => {
        if (input.amount.amount === 0) {
            return;
        }
        await ctx.payments.refund({
            payeeId: input.guestId,
            amount: input.amount,
            reference: input.bookingId,
            idempotencyKey: input.idempotencyKey,
        });
    };
