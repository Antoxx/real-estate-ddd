import type { Actor } from '../../../../shared/application/ports.ts';
import { forbidden, notFound } from '../../../../shared/kernel/errors.ts';
import type { BookingId } from '../../../../shared/kernel/ids.ts';
import type { BookingSnapshot } from '../../domain/booking.ts';
import type { BookingContext } from '../ports.ts';

/** A booking is visible to its guest and to the host only. */
export const getBooking =
    (ctx: BookingContext) =>
    async (actor: Actor, id: BookingId): Promise<BookingSnapshot> => {
        const booking = await ctx.bookings.findById(id);
        if (!booking) {
            throw notFound('Booking', id);
        }
        const isAllowed =
            booking.guestId === actor.accountId || (await ctx.listings.canManage(booking.listingId, actor.accountId));
        if (!isAllowed) {
            throw forbidden('Only the guest or the host sees a booking');
        }
        return booking.toSnapshot();
    };
