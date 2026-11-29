import type { AccountId } from '../kernel/ids.ts';
import type { Money } from '../kernel/money.ts';

export type Charge = {
    payerId: AccountId;
    amount: Money;
    reference: string;
};

/** Stands in for a payment provider: remembers the charges and always succeeds. */
export class FakePaymentGateway {
    readonly charges: Charge[] = [];

    /** Records the charge instead of sending it to a provider. */
    async charge(charge: Charge): Promise<void> {
        this.charges.push(charge);
    }
}
