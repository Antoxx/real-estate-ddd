import { conflict } from '../../../../../shared/kernel/errors.ts';
import type { InMemoryDatabase } from '../../../../../shared/infra/persistence/in_memory.ts';
import type { AccountRepository } from '../../../application/ports.ts';
import { Account, type AccountSnapshot } from '../../../domain/account.ts';

/** Repositories of the context that keep snapshots in memory. */
export function inMemoryIdentityPersistence(db: InMemoryDatabase): { accounts: AccountRepository } {
    const store = db.store<AccountSnapshot>();
    const restore = (s: AccountSnapshot | null | undefined) => (s ? Account.restore(s) : null);
    return {
        accounts: {
            save: async (account) => {
                // The same safety net as the unique column of the PostgreSQL adapter.
                if (store.find((row) => row.email === account.email && row.id !== account.id).length > 0) {
                    throw conflict('email_taken', `An account with email ${account.email} already exists`);
                }
                store.save(account, account.toSnapshot());
            },
            findById: async (id) => restore(store.get(id)),
            findByEmail: async (email) => restore(store.find((row) => row.email === email)[0]),
        },
    };
}
