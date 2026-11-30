import type { DateRange, LocalDate } from '../../../shared/kernel/dates.ts';
import type { AccountId, DealId, ListingId, PropertyId } from '../../../shared/kernel/ids.ts';

/** The applicant signed: the listing is taken. `lease` is the term of a lease, null for a purchase. */
export type DealSigned = {
    readonly type: 'deal.signed';
    readonly dealId: DealId;
    readonly listingId: ListingId;
    readonly propertyId: PropertyId;
    readonly applicantId: AccountId;
    readonly lease: DateRange | null;
};

/** The handover is confirmed. After a purchase the applicant is the new owner of the property. */
export type DealClosed = {
    readonly type: 'deal.closed';
    readonly dealId: DealId;
    readonly listingId: ListingId;
    readonly propertyId: PropertyId;
    readonly kind: 'purchase' | 'lease';
    readonly applicantId: AccountId;
    readonly closedOn: LocalDate;
};
