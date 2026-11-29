import type { DateRange, LocalDate } from '../../shared/kernel/dates.ts';
import type { ListingId } from '../../shared/kernel/ids.ts';

export type BookingFacade = {
    /** Fails with `dates_unavailable` when a hold or a booking is inside the range. */
    blockDates(listingId: ListingId, range: DateRange, ref: string): Promise<void>;
    /** Cancels the stays that have not ended by `from`; returns how many. */
    cancelFutureBookings(listingId: ListingId, from: LocalDate): Promise<number>;
};
