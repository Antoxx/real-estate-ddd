import { conflict } from '../../../../../shared/kernel/errors.ts';
import { isUniqueViolation, type PostgresContext } from '../../../../../shared/infra/persistence/postgres/database.ts';
import type { AccountRepository } from '../../../application/ports.ts';
import { Account, type AccountSnapshot } from '../../../domain/account.ts';
import type { IdentityTables } from './postgres_schema.ts';

const TABLE = 'identity_accounts';

/** Repositories of the context that keep snapshots in PostgreSQL. */
export function postgresIdentityPersistence(pg: PostgresContext): { accounts: AccountRepository } {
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
    };
}
