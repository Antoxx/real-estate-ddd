import type { DateRange } from '../../../shared/kernel/dates.ts';
import type { ListingId, PropertyId } from '../../../shared/kernel/ids.ts';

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
