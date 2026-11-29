import { AggregateRoot, type Snapshot } from '../../../shared/kernel/aggregate_root.ts';
import { invariant } from '../../../shared/kernel/errors.ts';
import { newId, type AccountId } from '../../../shared/kernel/ids.ts';

export type AccountSnapshot = {
    name: string;
    email: string;
} & Snapshot<AccountId>;

/** A person or a company that uses the platform. Being an owner, a guest or an agent is a role in another context. */
export class Account extends AggregateRoot<AccountId> {
    private constructor(
        id: AccountId,
        version: number,
        readonly name: string,
        readonly email: string,
    ) {
        super(id, version);
    }

    /** Creates an account; the email is normalised because it identifies the account. */
    static register(input: { name: string; email: string }): Account {
        const name = input.name.trim();
        const email = input.email.trim().toLowerCase();
        invariant(name.length > 0, 'invalid_account', 'Name must not be empty');
        invariant(/^[^@\s]+@[^@\s]+$/.test(email), 'invalid_account', 'Email is not valid');
        return new Account(newId(), 0, name, email);
    }

    /** Rebuilds the aggregate from a stored snapshot. No rule is checked: the data was valid when saved. */
    static restore(s: AccountSnapshot): Account {
        return new Account(s.id, s.version, s.name, s.email);
    }

    /** The plain-data form that repositories store and use cases return. */
    toSnapshot(): AccountSnapshot {
        return { id: this.id, version: this.version, name: this.name, email: this.email };
    }
}
