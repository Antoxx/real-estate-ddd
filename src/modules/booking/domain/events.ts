import type { DateRange } from '../../../shared/kernel/dates.ts';
import type { AccountId, BookingId, ListingId, PropertyId } from '../../../shared/kernel/ids.ts';
import type { Money } from '../../../shared/kernel/money.ts';

/**
 * Dates of a listing are no longer free: held for a request, booked or blocked.
 * `ref` names what took them and is the key to give them back.
 */
export type DatesTaken = {
    readonly type: 'booking.dates_taken';
    readonly listingId: ListingId;
    readonly ref: string;
    readonly range: DateRange;
};

/** The dates taken under `ref` are free again. */
export type DatesReleased = {
    readonly type: 'booking.dates_released';
    readonly listingId: ListingId;
    readonly ref: string;
};

/**
 * The term of a lease is taken out of short-term booking on every open listing of the property.
 * `ref` is the reference the dates were asked under: the answer to whoever asked.
 */
export type LeaseDatesBlocked = {
    readonly type: 'booking.lease_dates_blocked';
    readonly propertyId: PropertyId;
    readonly ref: string;
};

/** The term of a lease could not be taken: a guest already holds dates inside it. Nothing was changed. */
export type LeaseDatesRefused = {
    readonly type: 'booking.lease_dates_refused';
    readonly propertyId: PropertyId;
    readonly ref: string;
    readonly reason: 'dates_unavailable';
};

type BookingEvent<TType extends string> = {
    readonly type: TType;
    readonly bookingId: BookingId;
    readonly listingId: ListingId;
    readonly guestId: AccountId;
    readonly range: DateRange;
};

/** A guest asked for dates, and the host has to answer before the hold runs out. */
export type BookingRequested = BookingEvent<'booking.requested'> & {
    /** ISO timestamp. */
    readonly holdExpiresAt: string;
};

/**
 * The stay is agreed, by an instant booking or by the host, and now has to be paid. The dates are
 * taken; the stay is not confirmed until the money is.
 */
export type BookingPaymentDue = BookingEvent<'booking.payment_due'> & {
    readonly amount: Money;
};

/** The stay is agreed and paid. */
export type BookingConfirmed = BookingEvent<'booking.confirmed'>;

/** The guest could not be charged: the stay is over before it began, and its dates are free. */
export type BookingPaymentFailed = BookingEvent<'booking.payment_failed'> & {
    readonly reason: string;
};

/** The host declined the request. */
export type BookingRejected = BookingEvent<'booking.rejected'>;

/** The host did not answer in time. */
export type BookingExpired = BookingEvent<'booking.expired'>;

export type CancelledBy = 'guest' | 'host' | 'property_sold';

/**
 * A requested or confirmed stay was called off; `by` tells who or what ended it.
 * `refund` is what the guest is owed back, decided at the moment of the cancellation; it may be zero.
 */
export type BookingCancelled = BookingEvent<'booking.cancelled'> & {
    readonly by: CancelledBy;
    readonly refund: Money;
};
