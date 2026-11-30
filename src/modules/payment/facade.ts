import type { AccountId } from '../../shared/kernel/ids.ts';
import type { Money } from '../../shared/kernel/money.ts';

/** What other modules may ask the payment context. */
export type PaymentFacade = {
    /** Whether the account has a card on file. */
    canCharge(accountId: AccountId): Promise<boolean>;
    /** Takes the money once per `reference`; a `conflict` error when the card cannot be charged. */
    charge(charge: { payerId: AccountId; amount: Money; reference: string }): Promise<void>;
    /** Gives back a part of what was paid for `reference`, once per `idempotencyKey`. */
    refund(refund: { payeeId: AccountId; amount: Money; reference: string; idempotencyKey: string }): Promise<void>;
};
