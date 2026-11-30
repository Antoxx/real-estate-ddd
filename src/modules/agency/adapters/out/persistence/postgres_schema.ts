import {
    documentTable,
    statements,
    type Doc,
    type ModuleSchema,
} from '../../../../../shared/infra/persistence/postgres/schema.ts';

export type AgencyTables = {
    agency_agencies: Doc;
    agency_mandates: Doc & { property_id: string };
};

/** The tables of the agency context and how they came to be. */
export const agencySchema: ModuleSchema = {
    module: 'agency',
    tables: ['agency_agencies', 'agency_mandates'],
    migrations: [
        {
            name: '001_agencies_and_mandates',
            up: statements(
                documentTable('agency_agencies'),
                documentTable('agency_mandates', ', property_id text not null'),
                'create index on agency_mandates (property_id)',
            ),
        },
    ],
};
