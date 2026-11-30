import { AggregateRoot, type Snapshot } from '../../../shared/kernel/aggregate_root.ts';
import { conflict, invariant } from '../../../shared/kernel/errors.ts';
import { newId, type AccountId, type PaymentId } from '../../../shared/kernel/ids.ts';
import { money, type Money } from '../../../shared/kernel/money.ts';

export type RefundRecord = {
    /** Whoever asks for a refund names it; the same name twice is the same refund. */
    key: string;
    amount: Money;
};

export type PaymentSnapshot = {
    /** What was paid for: the id of a booking or of a deal. One payment per reference. */
    reference: string;
    payerId: AccountId;
    amount: Money;
    /** The provider's name for the charge: a refund is made against it. */
    chargeRef: string;
    refunds: RefundRecord[];
} & Snapshot<PaymentId>;

/**
 * Money that was taken from a payer for one thing, and what of it was given back. It exists only
 * for a charge that succeeded: a declined one leaves nothing behind.
 */
export class Payment extends AggregateRoot<PaymentId> {
    readonly #refunds: RefundRecord[];

    private constructor(
        id: PaymentId,
        version: number,
        readonly reference: string,
        readonly payerId: AccountId,
        readonly amount: Money,
        readonly chargeRef: string,
        refunds: RefundRecord[],
    ) {
        super(id, version);
        this.#refunds = refunds;
    }

    /** Records a charge the provider has just made. */
    static taken(input: { reference: string; payerId: AccountId; amount: Money; chargeRef: string }): Payment {
        return new Payment(newId(), 0, input.reference, input.payerId, input.amount, input.chargeRef, []);
    }

    /** Rebuilds the aggregate from a stored snapshot. No rule is checked: the data was valid when saved. */
    static restore(s: PaymentSnapshot): Payment {
        return new Payment(s.id, s.version, s.reference, s.payerId, s.amount, s.chargeRef, [...s.refunds]);
    }

    /** How much of the payment was given back so far. */
    get refunded(): Money {
        const total = this.#refunds.reduce((sum, refund) => sum + refund.amount.amount, 0);
        return money(total, this.amount.currency);
    }

    /** Whether the refund with this key is already on record. */
    hasRefund(key: string): boolean {
        return this.#refunds.some((refund) => refund.key === key);
    }

    /** Nobody gets back more than they paid, or in another currency. */
    assertCanRefund(amount: Money): void {
        invariant(amount.currency === this.amount.currency, 'currency_mismatch', 'A refund is in the paid currency');
        if (this.refunded.amount + amount.amount > this.amount.amount) {
            throw conflict('refund_exceeds_payment', 'A payment cannot be refunded beyond what was paid');
        }
    }

    /** Records a refund the provider has just made. The same key twice is recorded once. */
    recordRefund(key: string, amount: Money): void {
        if (this.hasRefund(key)) {
            return;
        }
        this.assertCanRefund(amount);
        this.#refunds.push({ key, amount });
    }

    /** The plain-data form that repositories store. */
    toSnapshot(): PaymentSnapshot {
        return {
            id: this.id,
            version: this.version,
            reference: this.reference,
            payerId: this.payerId,
            amount: this.amount,
            chargeRef: this.chargeRef,
            refunds: [...this.#refunds],
        };
    }
}

/** The error for a second payment for the same thing. */
export const duplicatePayment = (reference: string) =>
    conflict('duplicate_payment', `A payment for ${reference} already exists`);
