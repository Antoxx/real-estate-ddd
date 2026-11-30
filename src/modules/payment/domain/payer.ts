import { AggregateRoot, type Snapshot } from '../../../shared/kernel/aggregate_root.ts';
import { conflict } from '../../../shared/kernel/errors.ts';
import type { AccountId } from '../../../shared/kernel/ids.ts';

/** A card as the payment provider knows it. The number itself never reaches this application. */
export type Card = {
    /** The provider's name for the card: enough to charge it, useless anywhere else. */
    ref: string;
    brand: string;
    last4: string;
};

export type PayerSnapshot = {
    /** The provider's name for the account. */
    customerRef: string;
    card: Card | null;
} & Snapshot<AccountId>;

/**
 * An account as somebody who pays: what the payment provider calls them and which card they
 * agreed to be charged on. One card at a time; a new one replaces the old.
 */
export class Payer extends AggregateRoot<AccountId> {
    #card: Card | null;

    private constructor(
        id: AccountId,
        version: number,
        readonly customerRef: string,
        card: Card | null,
    ) {
        super(id, version);
        this.#card = card;
    }

    /** An account becomes a payer once the provider knows it. */
    static open(input: { accountId: AccountId; customerRef: string }): Payer {
        return new Payer(input.accountId, 0, input.customerRef, null);
    }

    /** Rebuilds the aggregate from a stored snapshot. No rule is checked: the data was valid when saved. */
    static restore(s: PayerSnapshot): Payer {
        return new Payer(s.id, s.version, s.customerRef, s.card);
    }

    get card(): Card | null {
        return this.#card;
    }

    /** The payer agrees to be charged on this card from now on. */
    putCardOnFile(card: Card): void {
        this.#card = card;
    }

    /** The card to charge; there is nothing to charge without one. */
    cardToCharge(): Card {
        if (!this.#card) {
            throw noPaymentMethod();
        }
        return this.#card;
    }

    /** The plain-data form that repositories store. */
    toSnapshot(): PayerSnapshot {
        return { id: this.id, version: this.version, customerRef: this.customerRef, card: this.#card };
    }
}

/** The error for charging somebody who never put a card on file. */
export const noPaymentMethod = () => conflict('no_payment_method', 'The payer has no card on file');
