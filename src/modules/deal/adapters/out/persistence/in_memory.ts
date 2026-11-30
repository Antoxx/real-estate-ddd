import { conflict } from '../../../../../shared/kernel/errors.ts';
import type { InMemoryDatabase } from '../../../../../shared/infra/persistence/in_memory.ts';
import type { DealRepository } from '../../../application/ports.ts';
import { Deal, type DealSnapshot } from '../../../domain/deal.ts';

const isBinding = (row: DealSnapshot) => ['signing', 'signed', 'closing', 'closed'].includes(row.status);

/** Repositories of the context that keep snapshots in memory. */
export function inMemoryDealPersistence(db: InMemoryDatabase): { deals: DealRepository } {
    const store = db.store<DealSnapshot>();
    return {
        deals: {
            save: async (deal) => {
                // The same safety net as the unique index of the PostgreSQL adapter.
                const isTaken =
                    deal.isBinding &&
                    store.find((row) => row.listingId === deal.listingId && row.id !== deal.id).some(isBinding);
                if (isTaken) {
                    throw conflict('listing_taken', 'Another deal for this listing is already signed');
                }
                store.save(deal, deal.toSnapshot());
            },
            findById: async (id) => {
                const row = store.get(id);
                return row ? Deal.restore(row) : null;
            },
            findByListing: async (listingId) => store.find((row) => row.listingId === listingId).map(Deal.restore),
            findWaitingSince: async (deadline) =>
                store
                    .find(
                        (row) =>
                            row.status === 'signing' &&
                            row.signingStartedAt !== null &&
                            row.signingStartedAt <= deadline.toISOString(),
                    )
                    .map(Deal.restore),
        },
    };
}
