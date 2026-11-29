import type { BookingContext } from './ports.ts';
import { blockDates } from './use_cases/block_dates.ts';
import { cancelBooking, cancelFutureBookings } from './use_cases/cancel_booking.ts';
import { decideBooking } from './use_cases/decide_booking.ts';
import { expireStaleHolds } from './use_cases/expire_stale_holds.ts';
import { getBooking } from './use_cases/get_booking.ts';
import { requestBooking } from './use_cases/request_booking.ts';

/** Binds every use case of the context to its ports. */
export const bookingUseCases = (ctx: BookingContext) => ({
    requestBooking: requestBooking(ctx),
    decideBooking: decideBooking(ctx),
    cancelBooking: cancelBooking(ctx),
    cancelFutureBookings: cancelFutureBookings(ctx),
    expireStaleHolds: expireStaleHolds(ctx),
    blockDates: blockDates(ctx),
    getBooking: getBooking(ctx),
});
export type BookingUseCases = ReturnType<typeof bookingUseCases>;
