import {
    documentTable,
    statements,
    type Doc,
    type ModuleSchema,
} from '../../../../../shared/infra/persistence/postgres/schema.ts';

export type BookingTables = {
    booking_calendars: Doc;
    booking_bookings: Doc & { listing_id: string; status: string; hold_expires_at: Date | null };
};

/** The tables of the booking context and how they came to be. */
export const bookingSchema: ModuleSchema = {
    module: 'booking',
    tables: ['booking_calendars', 'booking_bookings'],
    migrations: [
        {
            name: '001_calendars_and_bookings',
            up: statements(
                documentTable('booking_calendars'),
                documentTable(
                    'booking_bookings',
                    ', listing_id text not null, status text not null, hold_expires_at timestamptz',
                ),
                'create index on booking_bookings (listing_id)',
            ),
        },
        {
            name: '002_refund',
            // The new field of the booking snapshot. Stays cancelled before refunds existed keep
            // null: nothing was decided for them, and nothing is paid back by this migration.
            up: statements(`update booking_bookings set data = data || '{"refund": null}'::jsonb`),
        },
        {
            name: '003_payment_failure',
            // The new field of the booking snapshot. No stay that exists by now failed to be paid.
            up: statements(`update booking_bookings set data = data || '{"paymentFailure": null}'::jsonb`),
        },
    ],
};
