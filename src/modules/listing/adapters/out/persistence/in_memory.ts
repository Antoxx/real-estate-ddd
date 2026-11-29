import type { InMemoryDatabase } from '../../../../../shared/infra/persistence/in_memory.ts';
import type { ListingRepository } from '../../../application/ports.ts';
import { Listing, type ListingSnapshot } from '../../../domain/listing.ts';
import { headlinePrice } from '../../../domain/offer.ts';

/** Repositories of the context that keep snapshots in memory. */
export function inMemoryListingPersistence(db: InMemoryDatabase): { listings: ListingRepository } {
    const store = db.store<ListingSnapshot>();
    return {
        listings: {
            save: async (listing) => store.save(listing, listing.toSnapshot()),
            findById: async (id) => {
                const row = store.get(id);
                return row ? Listing.restore(row) : null;
            },
            findByProperty: async (propertyId) =>
                store.find((row) => row.propertyId === propertyId).map(Listing.restore),
            search: async (criteria) =>
                store
                    .find(
                        (row) =>
                            row.status === 'published' &&
                            (!criteria.offerType || row.offer.type === criteria.offerType) &&
                            (!criteria.propertyKind || row.propertyKind === criteria.propertyKind) &&
                            (criteria.maxPrice === undefined || headlinePrice(row.offer).amount <= criteria.maxPrice),
                    )
                    .map(Listing.restore),
        },
    };
}
