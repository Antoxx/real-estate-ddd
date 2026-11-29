import type { AgencyContext } from './ports.ts';
import { addAgent } from './use_cases/add_agent.ts';
import { canActFor } from './use_cases/can_act_for.ts';
import { foundAgency } from './use_cases/found_agency.ts';
import { grantMandate } from './use_cases/grant_mandate.ts';
import { revokeMandate } from './use_cases/revoke_mandate.ts';

/** Binds every use case of the context to its ports. */
export const agencyUseCases = (ctx: AgencyContext) => ({
    foundAgency: foundAgency(ctx),
    addAgent: addAgent(ctx),
    grantMandate: grantMandate(ctx),
    revokeMandate: revokeMandate(ctx),
    canActFor: canActFor(ctx),
});
export type AgencyUseCases = ReturnType<typeof agencyUseCases>;
