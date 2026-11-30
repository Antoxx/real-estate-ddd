import type { DateRange, LocalDate } from '../../../shared/kernel/dates.ts';
import type { AccountId, DealId, ListingId, PropertyId } from '../../../shared/kernel/ids.ts';
import type { Money } from '../../../shared/kernel/money.ts';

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
    /** Names this attempt to sign. The dates are to be reserved, answered for and released under it. */
    readonly reservationRef: string;
};

/**
 * The signing of a lease did not go through: the dates were refused or nobody answered in time.
 * The deal is back to agreed terms, and whatever was reserved for it is no longer needed.
 */
export type LeaseSigningFailed = DealEvent<'deal.lease_signing_failed'> & {
    readonly reason: string;
    /** The attempt that failed: only what was reserved under it is to be released. */
    readonly reservationRef: string;
};

/**
 * Dates were reserved for an attempt to sign that is over: the answer came after the signing had
 * been given up, maybe after a new attempt had started. Nothing changes in the deal; the
 * reservation of that attempt, and only of that one, must be released.
 */
export type LeaseDatesNotNeeded = DealEvent<'deal.lease_dates_not_needed'> & {
    readonly reservationRef: string;
};

/** The deal is signed: the listing is taken. `lease` is the term of a lease, null for a purchase. */
export type DealSigned = DealEvent<'deal.signed'> & {
    readonly lease: DateRange | null;
};

/**
 * The owner's side confirmed the handover, and the applicant has to pay: the price, or the
 * deposit of a lease. The deal is not closed until the money is taken.
 */
export type DealPaymentDue = DealEvent<'deal.payment_due'> & {
    readonly amount: Money;
};

/** The applicant could not be charged: the deal is signed as before and may be closed again. */
export type DealClosingFailed = DealEvent<'deal.closing_failed'> & {
    readonly reason: string;
};

/** The handover is confirmed and paid. After a purchase the applicant is the new owner of the property. */
export type DealClosed = DealEvent<'deal.closed'> & {
    readonly kind: 'purchase' | 'lease';
    readonly closedOn: LocalDate;
};
