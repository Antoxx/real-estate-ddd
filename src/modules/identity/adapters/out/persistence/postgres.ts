import { conflict } from '../../../../../shared/kernel/errors.ts';
import { isUniqueViolation, type PostgresContext } from '../../../../../shared/infra/persistence/postgres/database.ts';
import type { AccountRepository, CredentialStore, SessionRepository } from '../../../application/ports.ts';
import { Account, type AccountSnapshot } from '../../../domain/account.ts';
import { Session, type SessionSnapshot } from '../../../domain/session.ts';
import type { IdentityTables } from './postgres_schema.ts';

const TABLE = 'identity_accounts';

/** Repositories of the context that keep snapshots in PostgreSQL. */
export function postgresIdentityPersistence(pg: PostgresContext): {
    accounts: AccountRepository;
    credentials: CredentialStore;
    sessions: SessionRepository;
} {
    const db = () => pg.tables<IdentityTables>();
    const restore = (row?: { data: unknown }) => (row ? Account.restore(row.data as AccountSnapshot) : null);
    return {
        accounts: {
            save: async (account) => {
                try {
                    await pg.save(TABLE, account, account.toSnapshot(), { email: account.email });
                } catch (error) {
                    // Two registrations at once: the use case of each found no such email, the column did.
                    if (isUniqueViolation(error, 'identity_accounts_email_key')) {
                        throw conflict('email_taken', `An account with email ${account.email} already exists`);
                    }
                    throw error;
                }
            },
            findById: async (id) =>
                restore(await db().selectFrom(TABLE).select('data').where('id', '=', id).executeTakeFirst()),
            findByEmail: async (email) =>
                restore(await db().selectFrom(TABLE).select('data').where('email', '=', email).executeTakeFirst()),
        },
        credentials: {
            setPasswordHash: async (accountId, passwordHash) => {
                await db()
                    .insertInto('identity_credentials')
                    .values({ account_id: accountId, password_hash: passwordHash })
                    .onConflict((target) => target.column('account_id').doUpdateSet({ password_hash: passwordHash }))
                    .execute();
            },
            findPasswordHash: async (accountId) => {
                const row = await db()
                    .selectFrom('identity_credentials')
                    .select('password_hash')
                    .where('account_id', '=', accountId)
                    .executeTakeFirst();
                return row?.password_hash ?? null;
            },
        },
        sessions: {
            save: (session) =>
                pg.save('identity_sessions', session, session.toSnapshot(), { token_hash: session.tokenHash }),
            findByTokenHash: async (tokenHash) => {
                const row = await db()
                    .selectFrom('identity_sessions')
                    .select('data')
                    .where('token_hash', '=', tokenHash)
                    .executeTakeFirst();
                return row ? Session.restore(row.data as SessionSnapshot) : null;
            },
        },
    };
}
