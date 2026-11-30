import type { DateRange, LocalDate } from '../../../shared/kernel/dates.ts';
import type { AccountId, DealId, ListingId, PropertyId } from '../../../shared/kernel/ids.ts';

type DealEvent<TType extends string> = {
    readonly type: TType;
    readonly dealId: DealId;
    readonly listingId: ListingId;
    readonly propertyId: PropertyId;
    readonly applicantId: AccountId;
};

/**
 * The applicant signed a lease, and the deal waits for the dates of its term to be reserved.
 * Nothing is final yet: the answer comes as an event of the booking context.
 */
export type LeaseSigningStarted = DealEvent<'deal.lease_signing_started'> & {
    readonly lease: DateRange;
};

/**
 * The signing of a lease did not go through: the dates were refused or nobody answered in time.
 * The deal is back to agreed terms, and whatever was reserved for it is no longer needed.
 */
export type LeaseSigningFailed = DealEvent<'deal.lease_signing_failed'> & {
    readonly reason: string;
};

/**
 * Dates were reserved for a lease that no longer waits for them: the answer came after the
 * signing had been given up. Nothing changes in the deal; the reservation must be released.
 */
export type LeaseDatesNotNeeded = DealEvent<'deal.lease_dates_not_needed'>;

/** The deal is signed: the listing is taken. `lease` is the term of a lease, null for a purchase. */
export type DealSigned = DealEvent<'deal.signed'> & {
    readonly lease: DateRange | null;
};

/** The handover is confirmed. After a purchase the applicant is the new owner of the property. */
export type DealClosed = DealEvent<'deal.closed'> & {
    readonly kind: 'purchase' | 'lease';
    readonly closedOn: LocalDate;
};
