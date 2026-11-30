import type { DateRange, LocalDate } from '../../../shared/kernel/dates.ts';
import type { AccountId, ListingId } from '../../../shared/kernel/ids.ts';
import type { Money } from '../../../shared/kernel/money.ts';
import type { BookingPolicy } from './booking_policy.ts';
import { Booking } from './booking.ts';
import type { Calendar } from './calendar.ts';
import type { CancelledBy } from './events.ts';

/**
 * Domain service. A stay lives in two aggregates: the guest's `Booking` and the `Calendar` of the
 * listing. Neither may know the other, yet they must change together: a booking without its dates
 * or dates without a booking is a broken stay. These functions are the only place that pairs them.
 */

/** Places a booking and takes its dates; fails with `dates_unavailable` when they are not free. */
export function reserveStay(input: {
    listing: { id: ListingId; nightlyRate: Money; minNights: number };
    guestId: AccountId;
    range: DateRange;
    policy: BookingPolicy;
    calendar: Calendar;
    now: Date;
}): Booking {
    const { listing, calendar, now } = input;
    const booking = Booking.place({
        listingId: listing.id,
        guestId: input.guestId,
        range: input.range,
        nightlyRate: listing.nightlyRate,
        minNights: listing.minNights,
        policy: input.policy,
        now,
    });
    calendar.reserve(
        {
            ref: booking.id,
            // A request only holds its dates until the host answers; an agreed stay takes them.
            kind: booking.status === 'requested' ? 'hold' : 'booking',
            range: booking.range,
            expiresAt: booking.holdExpiresAt,
        },
        now,
    );
    return booking;
}

/**
 * The host accepts: the stay now waits for its payment, and its hold becomes a permanent entry.
 * The dates are taken before the money is: a guest who is being charged must not lose them.
 */
export function acceptStay(booking: Booking, calendar: Calendar, now: Date): void {
    booking.accept(now);
    calendar.confirm(booking.id);
}

/**
 * The guest could not be charged: the stay is over and its dates are free again. False when the
 * stay does not wait for a payment, and then nothing is changed.
 */
export function failStayPayment(booking: Booking, calendar: Calendar, reason: string): boolean {
    if (!booking.failPayment(reason)) {
        return false;
    }
    calendar.release(booking.id);
    return true;
}

/** The host declines: the request is rejected and its dates are free again. */
export function rejectStay(booking: Booking, calendar: Calendar): void {
    booking.reject();
    calendar.release(booking.id);
}

/** The stay is called off, whoever did it: the booking is cancelled and its dates are free again. */
export function cancelStay(booking: Booking, calendar: Calendar, by: CancelledBy, today: LocalDate): void {
    booking.cancel(by, today);
    calendar.release(booking.id);
}

/** Expires a request nobody answered in time and frees its dates; false when there is nothing to expire. */
export function expireStay(booking: Booking, calendar: Calendar, now: Date): boolean {
    if (!booking.expire(now)) {
        return false;
    }
    calendar.release(booking.id);
    return true;
}
