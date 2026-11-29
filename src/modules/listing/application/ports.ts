import type { Clock, UnitOfWork } from '../../../shared/application/ports.ts';
import type { LocalDate } from '../../../shared/kernel/dates.ts';
import type { AccountId, ListingId, PropertyId } from '../../../shared/kernel/ids.ts';
import type { OfferType, PropertyKind } from '../../../shared/kernel/published_language.ts';
import type { Listing } from '../domain/listing.ts';

/** Search works on published listings only. The criteria are data, not SQL: each adapter translates them. */
export type ListingSearchCriteria = {
    offerType?: OfferType;
    propertyKind?: PropertyKind;
    maxPrice?: number;
};

export type ListingRepository = {
    save(listing: Listing): Promise<void>;
    findById(id: ListingId): Promise<Listing | null>;
    findByProperty(propertyId: PropertyId): Promise<Listing[]>;
    search(criteria: ListingSearchCriteria): Promise<Listing[]>;
};

export type ListedProperty = {
    id: PropertyId;
    ownerId: AccountId;
    kind: PropertyKind;
};

export type PropertyDirectory = {
    find(propertyId: PropertyId): Promise<ListedProperty | null>;
};

export type MandateChecker = {
    canActFor(query: {
        accountId: AccountId;
        propertyId: PropertyId;
        offerType: OfferType;
        on: LocalDate;
    }): Promise<boolean>;
};

export type ListingContext = {
    listings: ListingRepository;
    properties: PropertyDirectory;
    mandates: MandateChecker;
    clock: Clock;
    uow: UnitOfWork;
};
