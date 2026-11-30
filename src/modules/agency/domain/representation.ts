import type { LocalDate } from '../../../shared/kernel/dates.ts';
import { forbidden, notFound } from '../../../shared/kernel/errors.ts';
import type { AccountId, AgencyId, PropertyId } from '../../../shared/kernel/ids.ts';
import type { OfferType } from '../../../shared/kernel/published_language.ts';
import type { Agency } from './agency.ts';
import { Mandate } from './mandate.ts';

/**
 * Domain service. Whether an account may act for the owner of a property is not a fact of one
 * aggregate: a `Mandate` says which agency the owner trusts, an `Agency` says who works for it.
 */

/** What is being done for the owner: the kind of deal, the day and who the owner is by now. */
export type Errand = {
    offerType: OfferType;
    on: LocalDate;
    ownerId: AccountId;
};

/** The mandates of a property that cover the errand: not revoked, not expired, granted by the current owner. */
export function workingMandates(mandatesOfProperty: readonly Mandate[], errand: Errand): Mandate[] {
    return mandatesOfProperty.filter((mandate) => mandate.allows(errand.offerType, errand.on, errand.ownerId));
}

/** True when the account is an agent of an agency that holds a working mandate for the errand. */
export function actsForOwner(
    accountId: AccountId,
    mandatesOfProperty: readonly Mandate[],
    agencies: readonly Agency[],
    errand: Errand,
): boolean {
    return workingMandates(mandatesOfProperty, errand).some((mandate) =>
        agencies.some((agency) => agency.id === mandate.agencyId && agency.hasAgent(accountId)),
    );
}

/**
 * A port of the domain: who owns a property is a fact of another context. The rules about
 * mandates need it, so they declare the question here; an adapter answers it.
 */
export type Ownership = {
    /** The current owner of the property; null when there is no such property. */
    findOwner(propertyId: PropertyId): Promise<AccountId | null>;
};

/**
 * Grants a mandate. Only the owner of the property can let somebody act for them: a mandate
 * signed by anybody else would be worth nothing.
 */
export async function grantByOwner(
    grant: {
        propertyId: PropertyId;
        agencyId: AgencyId;
        offerTypes: OfferType[];
        validUntil: string;
        grantedBy: AccountId;
        today: LocalDate;
    },
    ownership: Ownership,
): Promise<Mandate> {
    const ownerId = await ownership.findOwner(grant.propertyId);
    if (!ownerId) {
        throw notFound('Property', grant.propertyId);
    }
    if (ownerId !== grant.grantedBy) {
        throw forbidden('Only the owner grants a mandate for a property');
    }
    return Mandate.grant(grant);
}
