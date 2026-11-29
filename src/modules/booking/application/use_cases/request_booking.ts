import type { Actor } from '../../../../shared/application/ports.ts';
import { dateRange, nights, toLocalDate } from '../../../../shared/kernel/dates.ts';
import { conflict, invariant } from '../../../../shared/kernel/errors.ts';
import type { ListingId } from '../../../../shared/kernel/ids.ts';
import { bookingPolicyFor } from '../../domain/booking_policy.ts';
import { Booking, type BookingSnapshot } from '../../domain/booking.ts';
import type { BookingContext } from '../ports.ts';

export type RequestBookingInput = {
    listingId: ListingId;
    from: string;
    to: string;
};

/**
 * The guest asks for dates. With instant booking the stay is confirmed and paid at once;
 * otherwise the dates are held until the owner answers or the hold expires.
 */
export const requestBooking =
    (ctx: BookingContext) =>
    (actor: Actor, input: RequestBookingInput): Promise<BookingSnapshot> =>
        ctx.uow.run(async () => {
            const listing = await ctx.listings.findBookable(input.listingId);
            if (!listing) {
                throw conflict('listing_not_bookable', 'The listing is not open for short-term booking');
            }

            const now = ctx.clock.now();
            const range = dateRange(input.from, input.to);
            invariant(range.from >= toLocalDate(now), 'dates_in_past', 'A stay cannot start in the past');
            invariant(
                nights(range) >= listing.minNights,
                'stay_too_short',
                `The minimal stay is ${listing.minNights} night(s)`,
            );

            const booking = Booking.place({
                listingId: listing.id,
                guestId: actor.accountId,
                range,
                nightlyRate: listing.nightlyRate,
                policy: bookingPolicyFor(listing.bookingMode, ctx.holdTtlHour),
                now,
            });

            const calendar = await ctx.calendars.get(listing.id);
            calendar.reserve(
                {
                    ref: booking.id,
                    kind: booking.status === 'confirmed' ? 'booking' : 'hold',
                    range,
                    expiresAt: booking.holdExpiresAt,
                },
                now,
            );

            await ctx.calendars.save(calendar);

            await ctx.events.publish(calendar.pullEvents());
            await ctx.bookings.save(booking);
            if (booking.status === 'confirmed') {
                await ctx.payments.charge({
                    payerId: booking.guestId,
                    amount: booking.total,
                    reference: booking.id,
                });
            }
            return booking.toSnapshot();
        });
