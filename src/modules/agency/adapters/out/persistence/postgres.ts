import type { PostgresContext } from '../../../../../shared/infra/persistence/postgres/database.ts';
import type { AgencyRepository, MandateRepository } from '../../../application/ports.ts';
import { Agency, type AgencySnapshot } from '../../../domain/agency.ts';
import { Mandate, type MandateSnapshot } from '../../../domain/mandate.ts';
import type { AgencyTables } from './postgres_schema.ts';

/** Repositories of the context that keep snapshots in PostgreSQL. */
export function postgresAgencyPersistence(pg: PostgresContext): {
    agencies: AgencyRepository;
    mandates: MandateRepository;
} {
    const db = () => pg.tables<AgencyTables>();
    const mandate = (row: { data: unknown }) => Mandate.restore(row.data as MandateSnapshot);
    return {
        agencies: {
            save: (agency) => pg.save('agency_agencies', agency, agency.toSnapshot()),
            findById: async (id) => {
                const row = await db()
                    .selectFrom('agency_agencies')
                    .select('data')
                    .where('id', '=', id)
                    .executeTakeFirst();
                return row ? Agency.restore(row.data as AgencySnapshot) : null;
            },
        },
        mandates: {
            save: (m) => pg.save('agency_mandates', m, m.toSnapshot(), { property_id: m.propertyId }),
            findById: async (id) => {
                const row = await db()
                    .selectFrom('agency_mandates')
                    .select('data')
                    .where('id', '=', id)
                    .executeTakeFirst();
                return row ? mandate(row) : null;
            },
            findByProperty: async (propertyId) => {
                const rows = await db()
                    .selectFrom('agency_mandates')
                    .select('data')
                    .where('property_id', '=', propertyId)
                    .execute();
                return rows.map(mandate);
            },
        },
    };
}
