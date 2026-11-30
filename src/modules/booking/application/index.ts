import type { BookingContext } from './ports.ts';
import { releaseDatesOfLease, reserveDatesForLease } from './use_cases/block_dates.ts';
import { cancelBooking, cancelStaysOfSoldProperty } from './use_cases/cancel_booking.ts';
import { decideBooking } from './use_cases/decide_booking.ts';
import { expireStaleHolds } from './use_cases/expire_stale_holds.ts';
import { getBooking } from './use_cases/get_booking.ts';
import { payForStay } from './use_cases/pay_for_stay.ts';
import { refundCancelledStay } from './use_cases/refund_cancelled_stay.ts';
import { republishTakenDates } from './use_cases/republish_taken_dates.ts';
import { requestBooking } from './use_cases/request_booking.ts';

/** Binds every use case of the context to its ports. */
export const bookingUseCases = (ctx: BookingContext) => ({
    requestBooking: requestBooking(ctx),
    decideBooking: decideBooking(ctx),
    cancelBooking: cancelBooking(ctx),
    cancelStaysOfSoldProperty: cancelStaysOfSoldProperty(ctx),
    expireStaleHolds: expireStaleHolds(ctx),
    reserveDatesForLease: reserveDatesForLease(ctx),
    releaseDatesOfLease: releaseDatesOfLease(ctx),
    getBooking: getBooking(ctx),
    payForStay: payForStay(ctx),
    refundCancelledStay: refundCancelledStay(ctx),
    republishTakenDates: republishTakenDates(ctx),
});
export type BookingUseCases = ReturnType<typeof bookingUseCases>;
