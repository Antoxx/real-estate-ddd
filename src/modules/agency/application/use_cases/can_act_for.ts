import type { LocalDate } from '../../../../shared/kernel/dates.ts';
import type { AccountId, PropertyId } from '../../../../shared/kernel/ids.ts';
import type { OfferType } from '../../../../shared/kernel/published_language.ts';
import { actsForOwner, workingMandates } from '../../domain/representation.ts';
import type { AgencyContext } from '../ports.ts';

export type CanActForQuery = {
    accountId: AccountId;
    propertyId: PropertyId;
    offerType: OfferType;
    on: LocalDate;
};

/** True when the account is an agent of an agency that holds a working mandate for the property. */
export const canActFor =
    (ctx: AgencyContext) =>
    async (query: CanActForQuery): Promise<boolean> => {
        const ownerId = await ctx.properties.findOwner(query.propertyId);
        if (!ownerId) {
            return false;
        }
        const errand = { offerType: query.offerType, on: query.on, ownerId };
        const mandates = await ctx.mandates.findByProperty(query.propertyId);
        const agencies = await Promise.all(
            workingMandates(mandates, errand).map((mandate) => ctx.agencies.findById(mandate.agencyId)),
        );
        return actsForOwner(
            query.accountId,
            mandates,
            agencies.filter((agency) => agency !== null),
            errand,
        );
    };
