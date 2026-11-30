import type { InMemoryDatabase } from '../../../../../shared/infra/persistence/in_memory.ts';
import { conflict } from '../../../../../shared/kernel/errors.ts';
import { nights, overlaps } from '../../../../../shared/kernel/dates.ts';
import type { BusyDates, ListingCard, ListingRepository, ListingSearchIndex } from '../../../application/ports.ts';
import { Listing, type ListingSnapshot } from '../../../domain/listing.ts';

/**
 * The order of the characters, not of a locale: the same order PostgreSQL gives with the "C"
 * collation, so a place in the results means the same in both adapters.
 */
const byCode = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Repositories and the search read model of the context, kept in memory. */
export function inMemoryListingPersistence(db: InMemoryDatabase): {
    listings: ListingRepository;
    listingSearch: ListingSearchIndex;
} {
    const store = db.store<ListingSnapshot>();
    const cards = db.table<ListingCard>();
    const busy = db.table<BusyDates & { id: string }>();
    const busyId = (listingId: string, ref: string) => `${listingId}:${ref}`;
    return {
        listings: {
            save: async (listing) => {
                // The same safety net as the unique index of the PostgreSQL adapter.
                const isDuplicate =
                    listing.isActive &&
                    store.find(
                        (row) =>
                            row.propertyId === listing.propertyId &&
                            row.offer.type === listing.offer.type &&
                            row.status !== 'closed' &&
                            row.id !== listing.id,
                    ).length > 0;
                if (isDuplicate) {
                    throw conflict(
                        'duplicate_listing',
                        `The property already has an active ${listing.offer.type} listing`,
                    );
                }
                store.save(listing, listing.toSnapshot());
            },
            findById: async (id) => {
                const row = store.get(id);
                return row ? Listing.restore(row) : null;
            },
            findByProperty: async (propertyId) =>
                store.find((row) => row.propertyId === propertyId).map(Listing.restore),
            findPublished: async () => store.find((row) => row.status === 'published').map(Listing.restore),
        },
        listingSearch: {
            put: async (card) => cards.put(card),
            remove: async (id) => cards.remove(id),
            clear: async () => {
                cards.find(() => true).forEach((card) => cards.remove(card.id));
                busy.find(() => true).forEach((row) => busy.remove(row.id));
            },
            markBusy: async (dates) => busy.put({ ...dates, id: busyId(dates.listingId, dates.ref) }),
            markFree: async (listingId, ref) => busy.remove(busyId(listingId, ref)),
            search: async (criteria) => {
                const city = criteria.city?.toLowerCase();
                const currency = criteria.maxPrice?.currency ?? criteria.currency;
                const { stay } = criteria;
                const isFree = (card: ListingCard) =>
                    !stay ||
                    (card.offerType === 'short_term_rent' &&
                        (card.minNights ?? 0) <= nights(stay) &&
                        busy.find((row) => row.listingId === card.id && overlaps(row.range, stay)).length === 0);
                const matched = cards
                    .find(
                        (card) =>
                            (!criteria.offerType || card.offerType === criteria.offerType) &&
                            (!criteria.propertyKind || card.propertyKind === criteria.propertyKind) &&
                            (!currency || card.price.currency === currency) &&
                            (!criteria.maxPrice || card.price.amount <= criteria.maxPrice.amount) &&
                            (!city || card.address.city.toLowerCase() === city) &&
                            isFree(card),
                    )
                    // Amounts compare within a currency only, so the currency goes first.
                    .sort(
                        (a, b) =>
                            byCode(a.price.currency, b.price.currency) ||
                            a.price.amount - b.price.amount ||
                            byCode(a.id, b.id),
                    );
                const { after } = criteria;
                const rest = after
                    ? matched.filter(
                          (card) =>
                              (byCode(card.price.currency, after.currency) ||
                                  card.price.amount - after.amount ||
                                  byCode(card.id, after.id)) > 0,
                      )
                    : matched;
                const items = rest.slice(0, criteria.limit);
                const last = items.at(-1);
                return {
                    items,
                    total: matched.length,
                    next:
                        last && rest.length > items.length
                            ? { currency: last.price.currency, amount: last.price.amount, id: last.id }
                            : null,
                };
            },
        },
    };
}
