import { notFound } from '../../../../shared/kernel/errors.ts';
import type { AccountId } from '../../../../shared/kernel/ids.ts';
import type { Money } from '../../../../shared/kernel/money.ts';
import type { PaymentContext } from '../ports.ts';

/**
 * Gives a part of a payment back to the card it came from, once per key. The provider is asked
 * before the refund is recorded: when the answer is lost, the next try asks again with the same
 * key, the provider pays nothing twice, and the record catches up.
 */
export const refund =
    (ctx: PaymentContext) =>
    async (input: { payeeId: AccountId; amount: Money; reference: string; idempotencyKey: string }): Promise<void> => {
        const payment = await ctx.payments.findByReference(input.reference);
        if (!payment) {
            throw notFound('Payment', `for ${input.reference}`);
        }
        if (payment.hasRefund(input.idempotencyKey)) {
            return;
        }
        payment.assertCanRefund(input.amount);
        await ctx.provider.refund({ chargeRef: payment.chargeRef, ...input });
        payment.recordRefund(input.idempotencyKey, input.amount);
        await ctx.payments.save(payment);
    };
