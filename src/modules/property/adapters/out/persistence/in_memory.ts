import type { InMemoryDatabase } from '../../../../../shared/infra/persistence/in_memory.ts';
import type { PropertyRepository } from '../../../application/ports.ts';
import { Property, type PropertySnapshot } from '../../../domain/property.ts';

/** Repositories of the context that keep snapshots in memory. */
export function inMemoryPropertyPersistence(db: InMemoryDatabase): { properties: PropertyRepository } {
    const store = db.store<PropertySnapshot>();
    return {
        properties: {
            save: async (property) => store.save(property, property.toSnapshot()),
            findById: async (id) => {
                const row = store.get(id);
                return row ? Property.restore(row) : null;
            },
        },
    };
}
