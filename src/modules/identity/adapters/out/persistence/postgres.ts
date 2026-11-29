import type { PostgresContext } from '../../../../../shared/infra/persistence/postgres/database.ts';
import type { AccountRepository } from '../../../application/ports.ts';
import { Account, type AccountSnapshot } from '../../../domain/account.ts';

const TABLE = 'identity_accounts';

/** Repositories of the context that keep snapshots in PostgreSQL. */
export function postgresIdentityPersistence(pg: PostgresContext): { accounts: AccountRepository } {
    const restore = (row?: { data: unknown }) => (row ? Account.restore(row.data as AccountSnapshot) : null);
    return {
        accounts: {
            save: (account) => pg.save(TABLE, account, account.toSnapshot(), { email: account.email }),
            findById: async (id) =>
                restore(await pg.db.selectFrom(TABLE).select('data').where('id', '=', id).executeTakeFirst()),
            findByEmail: async (email) =>
                restore(await pg.db.selectFrom(TABLE).select('data').where('email', '=', email).executeTakeFirst()),
        },
    };
}
