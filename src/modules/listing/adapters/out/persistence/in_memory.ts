import type { InMemoryDatabase } from '../../../../../shared/infra/persistence/in_memory.ts';
import type { ListingCard, ListingRepository, ListingSearchIndex } from '../../../application/ports.ts';
import { Listing, type ListingSnapshot } from '../../../domain/listing.ts';

/** Repositories and the search read model of the context, kept in memory. */
export function inMemoryListingPersistence(db: InMemoryDatabase): {
    listings: ListingRepository;
    listingSearch: ListingSearchIndex;
} {
    const store = db.store<ListingSnapshot>();
    const cards = db.table<ListingCard>();
    return {
        listings: {
            save: async (listing) => store.save(listing, listing.toSnapshot()),
            findById: async (id) => {
                const row = store.get(id);
                return row ? Listing.restore(row) : null;
            },
            findByProperty: async (propertyId) =>
                store.find((row) => row.propertyId === propertyId).map(Listing.restore),
        },
        listingSearch: {
            put: async (card) => cards.put(card),
            remove: async (id) => cards.remove(id),
            search: async (criteria) => {
                const city = criteria.city?.toLowerCase();
                const matched = cards
                    .find(
                        (card) =>
                            (!criteria.offerType || card.offerType === criteria.offerType) &&
                            (!criteria.propertyKind || card.propertyKind === criteria.propertyKind) &&
                            (criteria.maxPrice === undefined || card.price.amount <= criteria.maxPrice) &&
                            (!city || card.address.city.toLowerCase() === city),
                    )
                    .sort((a, b) => a.price.amount - b.price.amount || a.id.localeCompare(b.id));
                return {
                    items: matched.slice(criteria.offset, criteria.offset + criteria.limit),
                    total: matched.length,
                };
            },
        },
    };
}
