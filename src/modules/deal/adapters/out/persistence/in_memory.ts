import type { InMemoryDatabase } from '../../../../../shared/infra/persistence/in_memory.ts';
import type { DealRepository } from '../../../application/ports.ts';
import { Deal, type DealSnapshot } from '../../../domain/deal.ts';

/** Repositories of the context that keep snapshots in memory. */
export function inMemoryDealPersistence(db: InMemoryDatabase): { deals: DealRepository } {
    const store = db.store<DealSnapshot>();
    return {
        deals: {
            save: async (deal) => store.save(deal, deal.toSnapshot()),
            findById: async (id) => {
                const row = store.get(id);
                return row ? Deal.restore(row) : null;
            },
            findByListing: async (listingId) => store.find((row) => row.listingId === listingId).map(Deal.restore),
        },
    };
}
