import type { Actor } from '../../../../shared/application/ports.ts';
import { Agency, type AgencySnapshot } from '../../domain/agency.ts';
import type { AgencyContext } from '../ports.ts';

/** The actor founds an agency and becomes its director. */
export const foundAgency =
    (ctx: AgencyContext) =>
    async (actor: Actor, input: { name: string }): Promise<AgencySnapshot> => {
        const agency = Agency.found({ name: input.name, directorId: actor.accountId });
        await ctx.agencies.save(agency);
        return agency.toSnapshot();
    };
