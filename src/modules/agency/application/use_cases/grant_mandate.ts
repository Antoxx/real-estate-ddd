import type { Actor } from '../../../../shared/application/ports.ts';
import { toLocalDate } from '../../../../shared/kernel/dates.ts';
import { notFound } from '../../../../shared/kernel/errors.ts';
import type { AgencyId, PropertyId } from '../../../../shared/kernel/ids.ts';
import type { OfferType } from '../../../../shared/kernel/published_language.ts';
import type { MandateSnapshot } from '../../domain/mandate.ts';
import { grantByOwner } from '../../domain/representation.ts';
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
        if (!(await ctx.agencies.findById(input.agencyId))) {
            throw notFound('Agency', input.agencyId);
        }
        const mandate = await grantByOwner(
            { ...input, grantedBy: actor.accountId, today: toLocalDate(ctx.clock.now()) },
            ctx.properties,
        );
        await ctx.mandates.save(mandate);
        return mandate.toSnapshot();
    };
