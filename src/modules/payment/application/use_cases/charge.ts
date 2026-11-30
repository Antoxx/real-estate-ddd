import type { AccountId } from '../../../../shared/kernel/ids.ts';
import type { Money } from '../../../../shared/kernel/money.ts';
import { noPaymentMethod } from '../../domain/payer.ts';
import { Payment } from '../../domain/payment.ts';
import type { PaymentContext } from '../ports.ts';

/**
 * Takes the money for one thing from the card the payer put on file. Once per reference on our
 * side: a thing that is paid is not charged again. Once per `idempotencyKey` on the provider's
 * side: a try that is repeated after a lost answer takes nothing new.
 *
 * It joins the unit of work of whoever asks, so the record of a charge is saved together with
 * what the charge made true.
 */
export const charge =
    (ctx: PaymentContext) =>
    async (input: { payerId: AccountId; amount: Money; reference: string; idempotencyKey: string }): Promise<void> => {
        if (input.amount.amount === 0 || (await ctx.payments.findByReference(input.reference))) {
            return;
        }
        const payer = await ctx.payers.findById(input.payerId);
        if (!payer) {
            throw noPaymentMethod();
        }
        const chargeRef = await ctx.provider.charge({
            customerRef: payer.customerRef,
            cardRef: payer.cardToCharge().ref,
            ...input,
        });
        const { payerId, amount, reference } = input;
        await ctx.payments.save(Payment.taken({ payerId, amount, reference, chargeRef }));
    };
