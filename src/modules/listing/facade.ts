import type { AccountId, ListingId, PropertyId } from '../../shared/kernel/ids.ts';
import type { ListingSnapshot } from './domain/listing.ts';

export type ListingView = ListingSnapshot;

export type ListingFacade = {
    findListing(id: ListingId): Promise<ListingView | null>;
    listByProperty(propertyId: PropertyId): Promise<ListingView[]>;
    /** Is the account the owner of the listed property or an agent with a mandate for it? */
    canManage(id: ListingId, accountId: AccountId): Promise<boolean>;
    suspend(id: ListingId): Promise<void>;
    close(id: ListingId): Promise<void>;
};
