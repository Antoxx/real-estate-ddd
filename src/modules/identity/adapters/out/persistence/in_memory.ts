import { InMemoryStore } from '../../../../../shared/infra/persistence/in_memory.ts';
import type { AccountRepository } from '../../../application/ports.ts';
import { Account, type AccountSnapshot } from '../../../domain/account.ts';

/** Repositories of the context that keep snapshots in memory. */
export function inMemoryIdentityPersistence(): { accounts: AccountRepository } {
    const store = new InMemoryStore<AccountSnapshot>();
    const restore = (s: AccountSnapshot | null | undefined) => (s ? Account.restore(s) : null);
    return {
        accounts: {
            save: async (account) => store.save(account, account.toSnapshot()),
            findById: async (id) => restore(store.get(id)),
            findByEmail: async (email) => restore(store.find((row) => row.email === email)[0]),
        },
    };
}
