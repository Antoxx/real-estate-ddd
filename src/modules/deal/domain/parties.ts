import { forbidden } from '../../../shared/kernel/errors.ts';
import type { AccountId, ListingId } from '../../../shared/kernel/ids.ts';
import type { Deal } from './deal.ts';

/**
 * Domain service: the two sides of a deal. The applicant is written in the deal. The other side
 * is whoever manages the listing, and who that is this context does not know: it has to ask.
 */

/**
 * A port of the domain: the question the rules of a deal ask about the world, declared next to
 * them and answered by an adapter.
 */
export type ListingManagement = {
    /** Whether the account is the owner behind the listing or somebody who acts for the owner. */
    canManage(listingId: ListingId, accountId: AccountId): Promise<boolean>;
};

export type Party = 'applicant' | 'owner';

/** Which side of the deal the account is on. A stranger gets `forbidden`: a deal is its parties' business. */
export async function partyOf(deal: Deal, accountId: AccountId, management: ListingManagement): Promise<Party> {
    if (deal.applicantId === accountId) {
        return 'applicant';
    }
    if (await management.canManage(deal.listingId, accountId)) {
        return 'owner';
    }
    throw forbidden('Only the parties of a deal have access to it');
}

/** Fails with `forbidden` when the action belongs to the other side of the deal. */
export function assertParty(actual: Party, expected: Party, action: string): void {
    if (actual !== expected) {
        throw forbidden(`Only the ${expected === 'owner' ? "owner's side" : 'applicant'} can ${action}`);
    }
}
