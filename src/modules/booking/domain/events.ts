import type { DateRange } from '../../../shared/kernel/dates.ts';
import type { ListingId } from '../../../shared/kernel/ids.ts';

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
