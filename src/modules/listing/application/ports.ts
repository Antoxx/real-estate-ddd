import type { Clock, EventPublisher, UnitOfWork } from '../../../shared/application/ports.ts';
import type { DateRange } from '../../../shared/kernel/dates.ts';
import type { AccountId, ListingId, PropertyId } from '../../../shared/kernel/ids.ts';
import type { Money } from '../../../shared/kernel/money.ts';
import type { OfferType, PropertyKind } from '../../../shared/kernel/published_language.ts';
import type { Listing } from '../domain/listing.ts';
import type { Representation } from '../domain/management.ts';

/**
 * A row of the search read model: one published listing with the data of its property, shaped
 * for the list of results. It is derived from the aggregates and can be rebuilt from them.
 */
export type ListingCard = {
    id: ListingId;
    propertyId: PropertyId;
    propertyKind: PropertyKind;
    offerType: OfferType;
    /** The price, the monthly rent or the nightly rate. */
    price: Money;
    address: PropertyAddress;
    /** The shortest stay a short-term listing takes; null for the other kinds of offers. */
    minNights: number | null;
};

export type PropertyAddress = {
    country: string;
    city: string;
    street: string;
    building: string;
};

/** The criteria are data, not SQL: each adapter translates them. */
export type ListingSearchCriteria = {
    offerType?: OfferType;
    propertyKind?: PropertyKind;
    /** Only listings priced in this currency. */
    currency?: string;
    /** A price cap. It is an amount of money, so it has a currency: only listings priced in it match. */
    maxPrice?: Money;
    /** Matched as a whole, ignoring case. */
    city?: string;
    /** Only short-term listings that take a stay of this length and have every night of it free. */
    stay?: DateRange;
    limit: number;
    /** The page starts right after this place in the order of results; from the beginning when absent. */
    after?: SearchPosition;
};

/**
 * A place in the order of results: the sort key of a listing. Results are ordered by currency,
 * then by amount, then by id, so these three name a place exactly, whatever is added or removed
 * around it.
 */
export type SearchPosition = {
    currency: string;
    amount: number;
    id: ListingId;
};

export type ListingSearchResult = {
    items: ListingCard[];
    /** How many listings match the criteria, whatever the page; counted together with the page. */
    total: number;
    /** Where the next page starts; null when this page is the last one. */
    next: SearchPosition | null;
};

/** Dates of a listing that are not free, under the reference of whatever took them. */
export type BusyDates = {
    listingId: ListingId;
    ref: string;
    range: DateRange;
};

/**
 * The search read model. It holds published listings only, cheapest first, and the busy dates
 * of every listing, published or not: a suspended listing keeps its stays.
 */
export type ListingSearchIndex = {
    put(card: ListingCard): Promise<void>;
    /** A listing that is not in the index is not an error. */
    remove(id: ListingId): Promise<void>;
    markBusy(dates: BusyDates): Promise<void>;
    /** Dates that were not marked busy are not an error. */
    markFree(listingId: ListingId, ref: string): Promise<void>;
    search(criteria: ListingSearchCriteria): Promise<ListingSearchResult>;
    /** Empties the read model, the cards and the busy dates alike, to build it anew. */
    clear(): Promise<void>;
};

export type ListingRepository = {
    save(listing: Listing): Promise<void>;
    findById(id: ListingId): Promise<Listing | null>;
    findByProperty(propertyId: PropertyId): Promise<Listing[]>;
    /** Every published listing: what the search read model is built from. */
    findPublished(): Promise<Listing[]>;
};

export type ListedProperty = {
    id: PropertyId;
    ownerId: AccountId;
    kind: PropertyKind;
    address: PropertyAddress;
};

export type PropertyDirectory = {
    find(propertyId: PropertyId): Promise<ListedProperty | null>;
};

export type ListingContext = {
    listings: ListingRepository;
    search: ListingSearchIndex;
    properties: PropertyDirectory;
    /** Answers the question of the management rule; see `domain/management.ts`. */
    representation: Representation;
    events: EventPublisher;
    clock: Clock;
    uow: UnitOfWork;
};
