import type { InMemoryDatabase } from '../../../../../shared/infra/persistence/in_memory.ts';
import { conflict } from '../../../../../shared/kernel/errors.ts';
import type { AccountRepository, CredentialStore, SessionRepository } from '../../../application/ports.ts';
import { Account, type AccountSnapshot } from '../../../domain/account.ts';
import { Session, type SessionSnapshot } from '../../../domain/session.ts';

/** Repositories of the context that keep snapshots in memory. */
export function inMemoryIdentityPersistence(db: InMemoryDatabase): {
    accounts: AccountRepository;
    credentials: CredentialStore;
    sessions: SessionRepository;
} {
    const store = db.store<AccountSnapshot>();
    const hashes = db.table<{ id: string; passwordHash: string }>();
    const sessions = db.store<SessionSnapshot>();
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
        credentials: {
            setPasswordHash: async (accountId, passwordHash) => hashes.put({ id: accountId, passwordHash }),
            findPasswordHash: async (accountId) => hashes.find((row) => row.id === accountId)[0]?.passwordHash ?? null,
        },
        sessions: {
            save: async (session) => sessions.save(session, session.toSnapshot()),
            findByTokenHash: async (tokenHash) => {
                const [row] = sessions.find((candidate) => candidate.tokenHash === tokenHash);
                return row ? Session.restore(row) : null;
            },
        },
    };
}
