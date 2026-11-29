import type { InMemoryDatabase } from '../../../../../shared/infra/persistence/in_memory.ts';
import type { AgencyRepository, MandateRepository } from '../../../application/ports.ts';
import { Agency, type AgencySnapshot } from '../../../domain/agency.ts';
import { Mandate, type MandateSnapshot } from '../../../domain/mandate.ts';

/** Repositories of the context that keep snapshots in memory. */
export function inMemoryAgencyPersistence(db: InMemoryDatabase): {
    agencies: AgencyRepository;
    mandates: MandateRepository;
} {
    const agencies = db.store<AgencySnapshot>();
    const mandates = db.store<MandateSnapshot>();
    return {
        agencies: {
            save: async (agency) => agencies.save(agency, agency.toSnapshot()),
            findById: async (id) => {
                const row = agencies.get(id);
                return row ? Agency.restore(row) : null;
            },
        },
        mandates: {
            save: async (mandate) => mandates.save(mandate, mandate.toSnapshot()),
            findById: async (id) => {
                const row = mandates.get(id);
                return row ? Mandate.restore(row) : null;
            },
            findByProperty: async (propertyId) =>
                mandates.find((row) => row.propertyId === propertyId).map(Mandate.restore),
        },
    };
}
