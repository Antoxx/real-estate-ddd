import { expect, it } from 'vitest';
import {
    itBehavesLikeARepository,
    persistenceContract,
} from '../../../../../shared/infra/persistence/contract_testing.ts';
import { dateRange } from '../../../../../shared/kernel/dates.ts';
import { newId, type ListingId } from '../../../../../shared/kernel/ids.ts';
import { bookingPolicyFor } from '../../../domain/booking_policy.ts';
import { Booking } from '../../../domain/booking.ts';
import { inMemoryBookingPersistence } from './in_memory.ts';
import { bookingSchema } from './postgres_schema.ts';
import { postgresBookingPersistence } from './postgres.ts';

const now = new Date('2030-01-01T00:00:00.000Z');
const holdEnd = new Date('2030-01-02T00:00:00.000Z');
const booking = (mode: 'instant' | 'request' = 'request', listingId: ListingId = newId()) =>
    Booking.place({
        listingId,
        guestId: newId(),
        range: dateRange('2030-01-10', '2030-01-15'),
        nightlyRate: { amount: 100, currency: 'RUB' },
        minNights: 1,
        policy: bookingPolicyFor(mode, 24),
        now,
    });

persistenceContract(
    'BookingRepository contract',
    { inMemory: inMemoryBookingPersistence, postgres: postgresBookingPersistence, schema: bookingSchema },
    (storage) => {
        itBehavesLikeARepository({
            repository: () => storage().bookings,
            uow: () => storage().uow,
            create: booking,
            change: (saved) => saved.cancel('guest', '2030-01-01'),
        });

        it('finds a request from the very moment its hold ends, and not a moment earlier', async () => {
            const waiting = booking('request');
            await storage().bookings.save(waiting);
            const expired = async (at: Date) =>
                (await storage().bookings.findExpiredHolds(at)).map((found) => found.id);

            expect(await expired(new Date(holdEnd.getTime() - 1))).not.toContain(waiting.id);
            expect(await expired(holdEnd)).toContain(waiting.id);
            expect(await expired(new Date(holdEnd.getTime() + 1))).toContain(waiting.id);
        });

        it('does not take an agreed or an answered booking for an expired hold', async () => {
            const [instant, confirmed, rejected] = [booking('instant'), booking('request'), booking('request')];
            confirmed.accept(now);
            rejected.reject();
            for (const saved of [instant, confirmed, rejected]) {
                await storage().bookings.save(saved);
            }

            const expired = (await storage().bookings.findExpiredHolds(new Date('2031-01-01T00:00:00Z'))).map(
                (found) => found.id,
            );

            expect(expired).not.toContain(instant.id);
            expect(expired).not.toContain(confirmed.id);
            expect(expired).not.toContain(rejected.id);
        });

        it('finds the bookings of a listing that hold their dates, and no others', async () => {
            const listingId = newId<'Listing'>();
            const [requested, awaiting, confirmed, cancelled, unpaid, rejected, expired, foreign] = [
                booking('request', listingId),
                booking('instant', listingId),
                booking('instant', listingId),
                booking('request', listingId),
                booking('instant', listingId),
                booking('request', listingId),
                booking('request', listingId),
                booking('instant'),
            ];
            confirmed.settlePayment();
            unpaid.failPayment('payment_declined');
            cancelled.cancel('host', '2030-01-01');
            rejected.reject();
            expired.expire(new Date('2030-01-03T00:00:00Z'));
            for (const saved of [requested, awaiting, confirmed, cancelled, unpaid, rejected, expired, foreign]) {
                await storage().bookings.save(saved);
            }

            const active = await storage().bookings.findActiveByListing(listingId);

            expect(active.map((found) => found.id).sort()).toEqual([requested.id, awaiting.id, confirmed.id].sort());
        });
    },
);
