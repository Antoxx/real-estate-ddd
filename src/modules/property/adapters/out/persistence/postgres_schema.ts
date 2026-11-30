import {
    documentTable,
    statements,
    type Doc,
    type ModuleSchema,
} from '../../../../../shared/infra/persistence/postgres/schema.ts';

export type PropertyTables = {
    property_properties: Doc;
};

/** The tables of the property context and how they came to be. */
export const propertySchema: ModuleSchema = {
    module: 'property',
    tables: ['property_properties'],
    migrations: [{ name: '001_properties', up: statements(documentTable('property_properties')) }],
};
