import type { AccountId } from '../kernel/ids.ts';
import type { Money } from '../kernel/money.ts';

export type Charge = {
    payerId: AccountId;
    amount: Money;
    reference: string;
};

export type Refund = {
    payeeId: AccountId;
    amount: Money;
    reference: string;
    idempotencyKey: string;
};

/**
 * Stands in for a payment provider: remembers the charges and the refunds and always succeeds.
 * Like a real provider, it pays a refund once per idempotency key.
 */
export class FakePaymentGateway {
    readonly charges: Charge[] = [];

    readonly refunds: Refund[] = [];

    /** How many of the next refunds are paid and then reported as failed, to see a retry. */
    lostAnswersLeft = 0;

    /** Records the charge instead of sending it to a provider. */
    async charge(charge: Charge): Promise<void> {
        this.charges.push(charge);
    }

    /** Records the refund unless one with the same key is already there. */
    async refund(refund: Refund): Promise<void> {
        if (!this.refunds.some((paid) => paid.idempotencyKey === refund.idempotencyKey)) {
            this.refunds.push(refund);
        }
        if (this.lostAnswersLeft > 0) {
            this.lostAnswersLeft -= 1;
            throw new Error('The answer of the payment provider was lost');
        }
    }
}
