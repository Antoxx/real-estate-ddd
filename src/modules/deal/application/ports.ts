import type { Clock, UnitOfWork } from '../../../shared/application/ports.ts';
import type { DateRange, LocalDate } from '../../../shared/kernel/dates.ts';
import type { AccountId, DealId, ListingId, PropertyId } from '../../../shared/kernel/ids.ts';
import type { Money } from '../../../shared/kernel/money.ts';
import type { Deal } from '../domain/deal.ts';

export type DealRepository = {
    save(deal: Deal): Promise<void>;
    findById(id: DealId): Promise<Deal | null>;
    findByListing(listingId: ListingId): Promise<Deal[]>;
};

/** A listing as the deal context sees it. */
export type DealListing = {
    id: ListingId;
    propertyId: PropertyId;
    status: 'draft' | 'published' | 'suspended' | 'closed';
    offer:
        | { type: 'sale'; price: Money }
        | { type: 'long_term_rent'; monthlyRent: Money; deposit: Money; minTermMonths: number }
        | { type: 'short_term_rent' };
};

export type ListingCatalog = {
    find(listingId: ListingId): Promise<DealListing | null>;
    listByProperty(propertyId: PropertyId): Promise<DealListing[]>;
    canManage(listingId: ListingId, accountId: AccountId): Promise<boolean>;
    suspend(listingId: ListingId): Promise<void>;
    close(listingId: ListingId): Promise<void>;
};

export type ShortTermCalendar = {
    blockDates(listingId: ListingId, range: DateRange, ref: string): Promise<void>;
    cancelFutureBookings(listingId: ListingId, from: LocalDate): Promise<number>;
};

export type PropertyRegistry = {
    transferOwnership(propertyId: PropertyId, newOwnerId: AccountId): Promise<void>;
};

export type PaymentGateway = {
    charge(charge: { payerId: AccountId; amount: Money; reference: string }): Promise<void>;
};

export type DealContext = {
    deals: DealRepository;
    listings: ListingCatalog;
    calendar: ShortTermCalendar;
    properties: PropertyRegistry;
    payments: PaymentGateway;
    clock: Clock;
    uow: UnitOfWork;
};
