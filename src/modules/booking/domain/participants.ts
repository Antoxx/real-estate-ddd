import { forbidden } from '../../../shared/kernel/errors.ts';
import type { AccountId, ListingId } from '../../../shared/kernel/ids.ts';
import type { Booking } from './booking.ts';

/**
 * Domain service: the two sides of a stay. The guest is written in the booking. The host is
 * whoever stands behind the listing, and who that is this context does not know: it has to ask.
 */

/**
 * A port of the domain: the question the rules of a stay ask about the world, declared next to
 * them and answered by an adapter.
 */
export type Hosting = {
    /** Whether the account is the owner behind the listing or somebody who acts for the owner. */
    canManage(listingId: ListingId, accountId: AccountId): Promise<boolean>;
};

export type Participant = 'guest' | 'host';

/** Which side of the stay the account is on; null for a stranger. */
export async function participantIn(
    booking: Booking,
    accountId: AccountId,
    hosting: Hosting,
): Promise<Participant | null> {
    if (booking.guestId === accountId) {
        return 'guest';
    }
    return (await hosting.canManage(booking.listingId, accountId)) ? 'host' : null;
}

/** The side the account is on, or `forbidden`: a stay is the business of its guest and its host. */
export async function assertParticipant(
    booking: Booking,
    accountId: AccountId,
    hosting: Hosting,
): Promise<Participant> {
    const participant = await participantIn(booking, accountId, hosting);
    if (!participant) {
        throw forbidden('Only the guest or the host has access to a booking');
    }
    return participant;
}

/** Fails with `forbidden` unless the account is the host: only the host answers a request. */
export async function assertHost(booking: Booking, accountId: AccountId, hosting: Hosting): Promise<void> {
    if (!(await hosting.canManage(booking.listingId, accountId))) {
        throw forbidden('Only the owner or an agent with a mandate answers a booking request');
    }
}
