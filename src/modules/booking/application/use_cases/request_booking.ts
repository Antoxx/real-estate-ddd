import type { Actor } from '../../../../shared/application/ports.ts';
import { dateRange } from '../../../../shared/kernel/dates.ts';
import { conflict } from '../../../../shared/kernel/errors.ts';
import type { ListingId } from '../../../../shared/kernel/ids.ts';
import { bookingPolicyFor } from '../../domain/booking_policy.ts';
import type { BookingSnapshot } from '../../domain/booking.ts';
import { reserveStay } from '../../domain/stay.ts';
import type { BookingContext } from '../ports.ts';

export type RequestBookingInput = {
    listingId: ListingId;
    from: string;
    to: string;
};

/**
 * The guest asks for dates. With instant booking the dates are taken at once and the stay waits
 * for its payment; otherwise the dates are held until the owner answers or the hold expires.
 * Nobody is charged here: `booking.payment_due` asks for the money after the commit.
 */
export const requestBooking =
    (ctx: BookingContext) =>
    (actor: Actor, input: RequestBookingInput): Promise<BookingSnapshot> =>
        ctx.uow.run(async () => {
            const listing = await ctx.listings.findBookable(input.listingId);
            if (!listing) {
                throw conflict('listing_not_bookable', 'The listing is not open for short-term booking');
            }
            // A stay is paid later and without the guest around: better to refuse now than to let
            // the host accept what cannot be paid.
            if (!(await ctx.payments.canCharge(actor.accountId))) {
                throw conflict('no_payment_method', 'Put a card on file before booking');
            }

            const calendar = await ctx.calendars.get(listing.id);
            const booking = reserveStay({
                listing,
                guestId: actor.accountId,
                range: dateRange(input.from, input.to),
                policy: bookingPolicyFor(listing.bookingMode, ctx.holdTtlHour),
                calendar,
                now: ctx.clock.now(),
            });

            await ctx.calendars.save(calendar);
            await ctx.events.publish(calendar.pullEvents());
            await ctx.bookings.save(booking);
            await ctx.events.publish(booking.pullEvents());
            return booking.toSnapshot();
        });
