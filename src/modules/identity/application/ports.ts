import type { AccountId } from '../../../shared/kernel/ids.ts';
import type { Account } from '../domain/account.ts';

export type AccountRepository = {
    save(account: Account): Promise<void>;
    findById(id: AccountId): Promise<Account | null>;
    findByEmail(email: string): Promise<Account | null>;
};

export type IdentityContext = {
    accounts: AccountRepository;
};
