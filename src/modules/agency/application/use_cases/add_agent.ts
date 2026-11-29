import type { Actor } from '../../../../shared/application/ports.ts';
import { notFound } from '../../../../shared/kernel/errors.ts';
import type { AccountId, AgencyId } from '../../../../shared/kernel/ids.ts';
import type { AgencySnapshot } from '../../domain/agency.ts';
import type { AgencyContext } from '../ports.ts';

/** The director adds an account to the agents of the agency. */
export const addAgent =
    (ctx: AgencyContext) =>
    async (actor: Actor, input: { agencyId: AgencyId; agentId: AccountId }): Promise<AgencySnapshot> => {
        const agency = await ctx.agencies.findById(input.agencyId);
        if (!agency) {
            throw notFound('Agency', input.agencyId);
        }
        agency.addAgent(actor.accountId, input.agentId);
        await ctx.agencies.save(agency);
        return agency.toSnapshot();
    };
