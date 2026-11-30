import {
    documentTable,
    statements,
    type Doc,
    type ModuleSchema,
} from '../../../../../shared/infra/persistence/postgres/schema.ts';

export type IdentityTables = {
    identity_accounts: Doc & { email: string };
    /** Password hashes, apart from the accounts. */
    identity_credentials: { account_id: string; password_hash: string };
    identity_sessions: Doc & { token_hash: string };
};

/** The tables of the identity context and how they came to be. */
export const identitySchema: ModuleSchema = {
    module: 'identity',
    tables: ['identity_accounts', 'identity_credentials', 'identity_sessions'],
    migrations: [
        {
            name: '001_accounts',
            // The unique column is the safety net for "one account per email".
            up: statements(documentTable('identity_accounts', ', email text not null unique')),
        },
        {
            name: '002_passwords_and_sessions',
            up: statements(
                `create table identity_credentials (
           account_id text primary key,
           password_hash text not null
         )`,
                // A token is looked up by its digest on every request.
                documentTable('identity_sessions', ', token_hash text not null unique'),
            ),
        },
    ],
};
