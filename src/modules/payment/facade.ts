import type { AccountId } from '../../shared/kernel/ids.ts';
import type { Money } from '../../shared/kernel/money.ts';

/** What other modules may ask the payment context. */
export type PaymentFacade = {
    /** Whether the account has a card on file. */
    canCharge(accountId: AccountId): Promise<boolean>;
    /**
     * Takes the money once per `reference`, and asks the provider once per `idempotencyKey`.
     * A `conflict` error, `payment_declined` or `no_payment_method`, when the payer cannot be
     * charged; any other error means that nobody knows, and the same call may be made again.
     */
    charge(charge: { payerId: AccountId; amount: Money; reference: string; idempotencyKey: string }): Promise<void>;
    /** Gives back a part of what was paid for `reference`, once per `idempotencyKey`. */
    refund(refund: { payeeId: AccountId; amount: Money; reference: string; idempotencyKey: string }): Promise<void>;
};
