import type { LocalDate } from '../../../shared/kernel/dates.ts';
import type { AccountId } from '../../../shared/kernel/ids.ts';
import type { OfferType } from '../../../shared/kernel/published_language.ts';
import type { Agency } from './agency.ts';
import type { Mandate } from './mandate.ts';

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
