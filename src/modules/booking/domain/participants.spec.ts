import { describe, expect, it } from 'vitest';
import { dateRange } from '../../../shared/kernel/dates.ts';
import { asId } from '../../../shared/kernel/ids.ts';
import { bookingPolicyFor } from './booking_policy.ts';
import { Booking } from './booking.ts';
import { assertHost, assertParticipant, participantIn, type Hosting } from './participants.ts';

const [guest, host, stranger] = [asId<'Account'>('guest'), asId<'Account'>('host'), asId<'Account'>('stranger')];
const booking = Booking.place({
    listingId: asId('l1'),
    guestId: guest,
    range: dateRange('2030-01-10', '2030-01-15'),
    nightlyRate: { amount: 100, currency: 'RUB' },
    minNights: 1,
    policy: bookingPolicyFor('request', 24),
    now: new Date('2030-01-01T00:00:00Z'),
});

/** The host manages the listing, and the questions are remembered. */
function setup() {
    const asked: string[] = [];
    const hosting: Hosting = {
        canManage: async (listingId, accountId) => {
            asked.push(`${listingId}:${accountId}`);
            return accountId === host;
        },
    };
    return { hosting, asked };
}

describe('the sides of a stay', () => {
    it('are the guest written in the booking, with nobody asked, and whoever manages the listing', async () => {
        const { hosting, asked } = setup();

        expect(await participantIn(booking, guest, hosting)).toBe('guest');
        expect(asked).toEqual([]);
        expect(await participantIn(booking, host, hosting)).toBe('host');
        expect(asked).toEqual(['l1:host']);
    });

    it('do not include anybody else', async () => {
        const { hosting } = setup();

        expect(await participantIn(booking, stranger, hosting)).toBeNull();
        await expect(assertParticipant(booking, stranger, hosting)).rejects.toMatchObject({ kind: 'forbidden' });
        expect(await assertParticipant(booking, guest, hosting)).toBe('guest');
    });

    it('let only the host answer a request: the guest cannot accept their own', async () => {
        const { hosting } = setup();

        await expect(assertHost(booking, host, hosting)).resolves.toBeUndefined();
        await expect(assertHost(booking, guest, hosting)).rejects.toMatchObject({ kind: 'forbidden' });
        await expect(assertHost(booking, stranger, hosting)).rejects.toMatchObject({ kind: 'forbidden' });
    });
});
