import type { PostgresContext } from '../../../../../shared/infra/persistence/postgres/database.ts';
import type { PropertyRepository } from '../../../application/ports.ts';
import { Property, type PropertySnapshot } from '../../../domain/property.ts';
import type { PropertyTables } from './postgres_schema.ts';

const TABLE = 'property_properties';

/** Repositories of the context that keep snapshots in PostgreSQL. */
export function postgresPropertyPersistence(pg: PostgresContext): {
    properties: PropertyRepository;
} {
    const db = () => pg.tables<PropertyTables>();
    return {
        properties: {
            save: (property) => pg.save(TABLE, property, property.toSnapshot()),
            findById: async (id) => {
                const row = await db().selectFrom(TABLE).select('data').where('id', '=', id).executeTakeFirst();
                return row ? Property.restore(row.data as PropertySnapshot) : null;
            },
        },
    };
}
