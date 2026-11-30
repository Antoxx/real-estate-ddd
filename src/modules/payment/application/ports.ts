import type { AccountId } from '../../../shared/kernel/ids.ts';
import type { Money } from '../../../shared/kernel/money.ts';
import type { Card, Payer } from '../domain/payer.ts';
import type { Payment } from '../domain/payment.ts';

export type PayerRepository = {
    save(payer: Payer): Promise<void>;
    findById(accountId: AccountId): Promise<Payer | null>;
};

export type PaymentRepository = {
    save(payment: Payment): Promise<void>;
    findByReference(reference: string): Promise<Payment | null>;
};

/**
 * The company that moves the money. Every call may be repeated after a lost answer, so every call
 * that moves money must be safe to repeat: the provider takes or gives money once per repeat.
 *
 * A card the provider refuses is a `conflict` error: `card_refused` when it cannot be put on
 * file, `payment_declined` when it cannot be charged. Any other error means "nobody knows", and
 * the caller may try again.
 */
export type PaymentProvider = {
    /** Makes the account known to the provider; the same account always gets the same name. */
    openCustomer(accountId: AccountId): Promise<string>;
    /** Keeps the card behind a one-time token for later charges, with the consent of its holder. */
    saveCard(input: { customerRef: string; cardToken: string }): Promise<Card>;
    /** Takes the money and answers with the provider's name for the charge. Once per `idempotencyKey`. */
    charge(input: {
        customerRef: string;
        cardRef: string;
        payerId: AccountId;
        amount: Money;
        reference: string;
        idempotencyKey: string;
    }): Promise<string>;
    /** Gives money of a charge back to the card it came from. Once per `idempotencyKey`. */
    refund(input: {
        chargeRef: string;
        payeeId: AccountId;
        amount: Money;
        reference: string;
        idempotencyKey: string;
    }): Promise<void>;
};

export type PaymentContext = {
    payers: PayerRepository;
    payments: PaymentRepository;
    provider: PaymentProvider;
};
