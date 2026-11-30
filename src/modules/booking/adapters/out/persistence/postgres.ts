import type { PostgresContext } from '../../../../../shared/infra/persistence/postgres/database.ts';
import type { BookingRepository, CalendarRepository } from '../../../application/ports.ts';
import { Booking, type BookingSnapshot } from '../../../domain/booking.ts';
import { Calendar, type CalendarSnapshot } from '../../../domain/calendar.ts';
import type { BookingTables } from './postgres_schema.ts';

/** Repositories of the context that keep snapshots in PostgreSQL. */
export function postgresBookingPersistence(pg: PostgresContext): {
    bookings: BookingRepository;
    calendars: CalendarRepository;
} {
    const db = () => pg.tables<BookingTables>();
    const restore = (row: { data: unknown }) => Booking.restore(row.data as BookingSnapshot);
    return {
        bookings: {
            save: (booking) =>
                pg.save('booking_bookings', booking, booking.toSnapshot(), {
                    listing_id: booking.listingId,
                    status: booking.status,
                    hold_expires_at: booking.holdExpiresAt,
                }),
            findById: async (id) => {
                const row = await db()
                    .selectFrom('booking_bookings')
                    .select('data')
                    .where('id', '=', id)
                    .executeTakeFirst();
                return row ? restore(row) : null;
            },
            findExpiredHolds: async (now) => {
                const rows = await db()
                    .selectFrom('booking_bookings')
                    .select('data')
                    .where('status', '=', 'requested')
                    .where('hold_expires_at', '<=', now)
                    .execute();
                return rows.map(restore);
            },
            findActiveByListing: async (listingId) => {
                const rows = await db()
                    .selectFrom('booking_bookings')
                    .select('data')
                    .where('listing_id', '=', listingId)
                    .where('status', 'in', ['requested', 'awaiting_payment', 'confirmed'])
                    .execute();
                return rows.map(restore);
            },
        },
        calendars: {
            get: async (listingId) => {
                const row = await db()
                    .selectFrom('booking_calendars')
                    .select('data')
                    .where('id', '=', listingId)
                    .executeTakeFirst();
                return row ? Calendar.restore(row.data as CalendarSnapshot) : Calendar.empty(listingId);
            },
            save: (calendar) => pg.save('booking_calendars', calendar, calendar.toSnapshot()),
            findAll: async () => {
                const rows = await db().selectFrom('booking_calendars').select('data').execute();
                return rows.map((row) => Calendar.restore(row.data as CalendarSnapshot));
            },
        },
    };
}
