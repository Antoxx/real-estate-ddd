import type { InMemoryDatabase } from '../../../../../shared/infra/persistence/in_memory.ts';
import type { BookingRepository, CalendarRepository } from '../../../application/ports.ts';
import { Booking, type BookingSnapshot } from '../../../domain/booking.ts';
import { Calendar, type CalendarSnapshot } from '../../../domain/calendar.ts';

/** Repositories of the context that keep snapshots in memory. */
export function inMemoryBookingPersistence(db: InMemoryDatabase): {
    bookings: BookingRepository;
    calendars: CalendarRepository;
} {
    const bookings = db.store<BookingSnapshot>();
    const calendars = db.store<CalendarSnapshot>();
    return {
        bookings: {
            save: async (booking) => bookings.save(booking, booking.toSnapshot()),
            findById: async (id) => {
                const row = bookings.get(id);
                return row ? Booking.restore(row) : null;
            },
            findExpiredHolds: async (now) =>
                bookings
                    .find(
                        (row) =>
                            row.status === 'requested' &&
                            row.holdExpiresAt !== null &&
                            row.holdExpiresAt <= now.toISOString(),
                    )
                    .map(Booking.restore),
            findActiveByListing: async (listingId) =>
                bookings
                    .find(
                        (row) =>
                            row.listingId === listingId && (row.status === 'requested' || row.status === 'confirmed'),
                    )
                    .map(Booking.restore),
        },
        calendars: {
            get: async (listingId) => {
                const row = calendars.get(listingId);
                return row ? Calendar.restore(row) : Calendar.empty(listingId);
            },
            save: async (calendar) => calendars.save(calendar, calendar.toSnapshot()),
            findAll: async () => calendars.find(() => true).map(Calendar.restore),
        },
    };
}
