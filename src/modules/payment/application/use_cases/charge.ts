import type { AccountId } from '../../../../shared/kernel/ids.ts';
import type { Money } from '../../../../shared/kernel/money.ts';
import { noPaymentMethod } from '../../domain/payer.ts';
import { Payment } from '../../domain/payment.ts';
import type { PaymentContext } from '../ports.ts';

/**
 * Takes the money for one thing from the card the payer put on file, once per reference. It joins
 * the unit of work of whoever asks: a charge that fails undoes what it was for, and the record of
 * a charge is saved together with what was paid for.
 */
export const charge =
    (ctx: PaymentContext) =>
    async (input: { payerId: AccountId; amount: Money; reference: string }): Promise<void> => {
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
        await ctx.payments.save(Payment.taken({ ...input, chargeRef }));
    };
