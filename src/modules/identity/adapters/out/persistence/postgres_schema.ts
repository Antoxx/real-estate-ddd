import {
    documentTable,
    statements,
    type Doc,
    type ModuleSchema,
} from '../../../../../shared/infra/persistence/postgres/schema.ts';

export type IdentityTables = {
    identity_accounts: Doc & { email: string };
};

/** The tables of the identity context and how they came to be. */
export const identitySchema: ModuleSchema = {
    module: 'identity',
    tables: ['identity_accounts'],
    migrations: [
        {
            name: '001_accounts',
            // The unique column is the safety net for "one account per email".
            up: statements(documentTable('identity_accounts', ', email text not null unique')),
        },
    ],
};
