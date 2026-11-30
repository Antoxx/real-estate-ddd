import { conflict } from '../../../../../shared/kernel/errors.ts';
import type { AccountId } from '../../../../../shared/kernel/ids.ts';
import type { Money } from '../../../../../shared/kernel/money.ts';
import type { PaymentProvider } from '../../../application/ports.ts';

export type FakeCharge = { payerId: AccountId; amount: Money; reference: string };
export type FakeRefund = { payeeId: AccountId; amount: Money; reference: string; idempotencyKey: string };

/** The token of a card that can be put on file and is declined when charged, as the real provider has one. */
export const DECLINED_CARD_TOKEN = 'pm_card_chargeCustomerFail';

/**
 * Stands in for a payment provider: remembers the charges and the refunds and moves no money.
 * Like a real provider, it takes a charge and pays a refund once per idempotency key, and declines the card that is made to be declined.
 */
export class FakePaymentProvider implements PaymentProvider {
    readonly charges: FakeCharge[] = [];

    readonly refunds: FakeRefund[] = [];

    /** How many of the next refunds are paid and then reported as failed, to see a retry. */
    lostAnswersLeft = 0;

    /** The same for the next charges: the money is taken, and the answer never arrives. */
    lostChargeAnswersLeft = 0;

    #cards = 0;

    readonly #chargeKeys = new Set<string>();

    /** The same account always gets the same name. */
    async openCustomer(accountId: AccountId): Promise<string> {
        return `fake_customer_${accountId}`;
    }

    /** Makes up a card for any token that looks like one. */
    async saveCard(input: { customerRef: string; cardToken: string }) {
        if (!input.cardToken.startsWith('pm_')) {
            throw conflict('card_refused', 'The payment provider does not know this card token');
        }
        const kind = input.cardToken === DECLINED_CARD_TOKEN ? 'declined' : 'good';
        return {
            ref: `fake_card_${kind}_${++this.#cards}`,
            brand: 'visa',
            last4: kind === 'declined' ? '0341' : '4242',
        };
    }

    /** Records the charge instead of sending it to a provider. */
    async charge(input: {
        cardRef: string;
        payerId: AccountId;
        amount: Money;
        reference: string;
        idempotencyKey: string;
    }): Promise<string> {
        if (input.cardRef.startsWith('fake_card_declined')) {
            throw conflict('payment_declined', 'The card was declined');
        }
        if (!this.#chargeKeys.has(input.idempotencyKey)) {
            this.#chargeKeys.add(input.idempotencyKey);
            this.charges.push({ payerId: input.payerId, amount: input.amount, reference: input.reference });
        }
        if (this.lostChargeAnswersLeft > 0) {
            this.lostChargeAnswersLeft -= 1;
            throw new Error('The answer of the payment provider was lost');
        }
        return `fake_charge_${input.idempotencyKey}`;
    }

    /** Records the refund unless one with the same key is already there. */
    async refund(input: FakeRefund & { chargeRef: string }): Promise<void> {
        if (!this.refunds.some((paid) => paid.idempotencyKey === input.idempotencyKey)) {
            const { payeeId, amount, reference, idempotencyKey } = input;
            this.refunds.push({ payeeId, amount, reference, idempotencyKey });
        }
        if (this.lostAnswersLeft > 0) {
            this.lostAnswersLeft -= 1;
            throw new Error('The answer of the payment provider was lost');
        }
    }
}
