import type { LocalDate } from '../../../../shared/kernel/dates.ts';
import type { AccountId, PropertyId } from '../../../../shared/kernel/ids.ts';
import type { OfferType } from '../../../../shared/kernel/published_language.ts';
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
        const mandates = await ctx.mandates.findByProperty(query.propertyId);
        for (const mandate of mandates) {
            if (!mandate.allows(query.offerType, query.on, ownerId)) {
                continue;
            }
            const agency = await ctx.agencies.findById(mandate.agencyId);
            if (agency?.hasAgent(query.accountId)) {
                return true;
            }
        }
        return false;
    };
