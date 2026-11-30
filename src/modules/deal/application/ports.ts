import type { Clock, EventPublisher, UnitOfWork } from '../../../shared/application/ports.ts';
import type { AccountId, DealId, ListingId, PropertyId } from '../../../shared/kernel/ids.ts';
import type { Money } from '../../../shared/kernel/money.ts';
import type { Deal } from '../domain/deal.ts';
import type { ListedOffer } from '../domain/negotiation.ts';

export type DealRepository = {
    save(deal: Deal): Promise<void>;
    findById(id: DealId): Promise<Deal | null>;
    findByListing(listingId: ListingId): Promise<Deal[]>;
    /** Leases that started to wait for their dates at or before `deadline` and still wait. */
    findWaitingSince(deadline: Date): Promise<Deal[]>;
};

/** A listing as the deal context sees it. */
export type DealListing = {
    id: ListingId;
    propertyId: PropertyId;
    status: 'draft' | 'published' | 'suspended' | 'closed';
    offer: ListedOffer;
};

export type ListingCatalog = {
    find(listingId: ListingId): Promise<DealListing | null>;
    canManage(listingId: ListingId, accountId: AccountId): Promise<boolean>;
};

export type PaymentGateway = {
    charge(charge: { payerId: AccountId; amount: Money; reference: string }): Promise<void>;
};

export type DealContext = {
    deals: DealRepository;
    listings: ListingCatalog;
    payments: PaymentGateway;
    events: EventPublisher;
    clock: Clock;
    uow: UnitOfWork;
    /** How long a lease may wait for its dates before the signing is given up. */
    leaseSigningTimeoutMin: number;
};
