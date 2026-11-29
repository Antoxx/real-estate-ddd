import { InMemoryStore } from '../../../../../shared/infra/persistence/in_memory.ts';
import type { PropertyRepository } from '../../../application/ports.ts';
import { Property, type PropertySnapshot } from '../../../domain/property.ts';

/** Repositories of the context that keep snapshots in memory. */
export function inMemoryPropertyPersistence(): { properties: PropertyRepository } {
    const store = new InMemoryStore<PropertySnapshot>();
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
