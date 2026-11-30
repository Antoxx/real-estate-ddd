import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InMemoryDatabase } from '../../../../../shared/infra/persistence/in_memory.ts';
import { connectTestDatabase, TEST_DATABASE_URL } from '../../../../../shared/infra/persistence/postgres/testing.ts';
import type { UnitOfWork } from '../../../../../shared/application/ports.ts';
import { dateRange } from '../../../../../shared/kernel/dates.ts';
import { newId, type ListingId } from '../../../../../shared/kernel/ids.ts';
import type { CalendarRepository } from '../../../application/ports.ts';
import { inMemoryBookingPersistence } from './in_memory.ts';
import { bookingSchema } from './postgres_schema.ts';
import { postgresBookingPersistence } from './postgres.ts';

type Subject = {
    calendars: CalendarRepository;
    uow: UnitOfWork;
    close(): Promise<void>;
};

/** The same expectations for every adapter: this is what "database agnostic" means here. */
function contract(name: string, create: () => Promise<Subject>, isEnabled = true) {
    describe.skipIf(!isEnabled)(`CalendarRepository contract: ${name}`, () => {
        let subject: Subject;
        beforeAll(async () => {
            subject = await create();
        });
        afterAll(() => subject.close());

        const now = new Date('2030-01-01T00:00:00Z');
        const entry = (ref: string, from: string, to: string) => ({
            ref,
            kind: 'booking' as const,
            range: dateRange(from, to),
            expiresAt: null,
        });

        it('returns an empty calendar for a listing nobody booked', async () => {
            const { calendars } = subject;
            const calendar = await calendars.get(newId<'Listing'>());
            expect(calendar.version).toBe(0);
            expect(calendar.toSnapshot().entries).toEqual([]);
        });

        it('stores and restores entries', async () => {
            const { calendars } = subject;
            const id: ListingId = newId();
            const calendar = await calendars.get(id);
            calendar.reserve(entry('a', '2030-01-10', '2030-01-15'), now);
            await calendars.save(calendar);

            const restored = await calendars.get(id);
            expect(restored.version).toBe(1);
            expect(restored.toSnapshot().entries).toEqual([entry('a', '2030-01-10', '2030-01-15')]);
        });

        it('lets only one of two concurrent reservations win', async () => {
            const { calendars } = subject;
            const id: ListingId = newId();
            const first = await calendars.get(id);
            const second = await calendars.get(id);
            first.reserve(entry('a', '2030-01-10', '2030-01-15'), now);
            second.reserve(entry('b', '2030-01-12', '2030-01-14'), now);

            await calendars.save(first);
            await expect(calendars.save(second)).rejects.toMatchObject({
                code: 'concurrent_modification',
            });
            expect((await calendars.get(id)).toSnapshot().entries.map((e) => e.ref)).toEqual(['a']);
        });

        it('rolls a failed unit of work back', async () => {
            const { calendars, uow } = subject;
            const id: ListingId = newId();
            const failing = uow.run(async () => {
                const calendar = await calendars.get(id);
                calendar.reserve(entry('a', '2030-01-10', '2030-01-15'), now);
                await calendars.save(calendar);
                throw new Error('boom');
            });
            await expect(failing).rejects.toThrow('boom');
            expect((await calendars.get(id)).version).toBe(0);
        });
    });
}

contract('in-memory', async () => {
    const db = new InMemoryDatabase();
    return { ...inMemoryBookingPersistence(db), uow: db, close: async () => {} };
});

contract(
    'postgres',
    async () => {
        const pg = await connectTestDatabase([bookingSchema]);
        return { ...postgresBookingPersistence(pg), uow: pg, close: () => pg.close() };
    },
    !!TEST_DATABASE_URL,
);
