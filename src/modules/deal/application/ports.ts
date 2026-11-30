import type { Clock, EventPublisher, UnitOfWork } from '../../../shared/application/ports.ts';
import type { AccountId, DealId, ListingId } from '../../../shared/kernel/ids.ts';
import type { Money } from '../../../shared/kernel/money.ts';
import type { Deal } from '../domain/deal.ts';
import type { ListedForDeal } from '../domain/negotiation.ts';
import type { ListingManagement } from '../domain/parties.ts';

export type DealRepository = {
    save(deal: Deal): Promise<void>;
    findById(id: DealId): Promise<Deal | null>;
    findByListing(listingId: ListingId): Promise<Deal[]>;
    /** Leases that started to wait for their dates at or before `deadline` and still wait. */
    findWaitingSince(deadline: Date): Promise<Deal[]>;
};

/** Finds a listing and answers the questions the rules of a deal ask about it. */
export type ListingCatalog = ListingManagement & {
    find(listingId: ListingId): Promise<ListedForDeal | null>;
};

export type PaymentGateway = {
    /**
     * Takes the money once per `reference`. A `conflict` error when the payer cannot be charged;
     * any other error means that nobody knows, and the same call may be made again.
     */
    charge(charge: { payerId: AccountId; amount: Money; reference: string; idempotencyKey: string }): Promise<void>;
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
