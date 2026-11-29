import type { Actor } from '../../../../shared/application/ports.ts';
import { toLocalDate } from '../../../../shared/kernel/dates.ts';
import { forbidden, notFound } from '../../../../shared/kernel/errors.ts';
import type { AgencyId, PropertyId } from '../../../../shared/kernel/ids.ts';
import type { OfferType } from '../../../../shared/kernel/published_language.ts';
import { Mandate, type MandateSnapshot } from '../../domain/mandate.ts';
import type { AgencyContext } from '../ports.ts';

export type GrantMandateInput = {
    propertyId: PropertyId;
    agencyId: AgencyId;
    offerTypes: OfferType[];
    validUntil: string;
};

/** The owner lets an agency offer their property for the listed kinds of deals. */
export const grantMandate =
    (ctx: AgencyContext) =>
    async (actor: Actor, input: GrantMandateInput): Promise<MandateSnapshot> => {
        const ownerId = await ctx.properties.findOwner(input.propertyId);
        if (!ownerId) {
            throw notFound('Property', input.propertyId);
        }
        if (ownerId !== actor.accountId) {
            throw forbidden('Only the owner grants a mandate for a property');
        }
        if (!(await ctx.agencies.findById(input.agencyId))) {
            throw notFound('Agency', input.agencyId);
        }

        const mandate = Mandate.grant({
            ...input,
            grantedBy: actor.accountId,
            today: toLocalDate(ctx.clock.now()),
        });
        await ctx.mandates.save(mandate);
        return mandate.toSnapshot();
    };
