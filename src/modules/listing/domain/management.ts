import type { LocalDate } from '../../../shared/kernel/dates.ts';
import { forbidden } from '../../../shared/kernel/errors.ts';
import type { AccountId, PropertyId } from '../../../shared/kernel/ids.ts';
import type { OfferType } from '../../../shared/kernel/published_language.ts';

/**
 * Domain service: who may manage the offers for a property. The owner may; so may somebody who
 * acts for the owner. This context knows the owner, but whether an account acts for an owner is
 * decided elsewhere, so the rule has to ask.
 */

/**
 * A port of the domain: the question the rule asks about the world. It is declared here, next to
 * the rule that needs the answer, and in the words of this context; an adapter answers it.
 */
export type Representation = {
    /** Whether the account may act for the owner of the property in this kind of deal on that day. */
    canActFor(query: {
        accountId: AccountId;
        propertyId: PropertyId;
        offerType: OfferType;
        on: LocalDate;
    }): Promise<boolean>;
};

/** What the rule has to know about a property. */
export type ManagedProperty = {
    id: PropertyId;
    ownerId: AccountId;
};

export type ManagementQuery = {
    accountId: AccountId;
    property: ManagedProperty;
    offerType: OfferType;
    on: LocalDate;
};

/** The owner manages the offers for their property; so does whoever acts for the owner. */
export async function mayManage(query: ManagementQuery, representation: Representation): Promise<boolean> {
    const { accountId, property, offerType, on } = query;
    if (property.ownerId === accountId) {
        // The owner is not asked about: nobody has to vouch for them.
        return true;
    }
    return representation.canActFor({ accountId, propertyId: property.id, offerType, on });
}

/** Fails with `forbidden` unless the account may manage the offers for the property. */
export async function assertMayManage(query: ManagementQuery, representation: Representation): Promise<void> {
    if (!(await mayManage(query, representation))) {
        throw forbidden('Only the owner or an agent with a mandate manages the offers for this property');
    }
}
