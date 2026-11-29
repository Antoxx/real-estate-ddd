import type { CanActForQuery } from './application/use_cases/can_act_for.ts';

export type AgencyFacade = {
    /** May this account offer the property for this kind of deal on behalf of its owner? */
    canActFor(query: CanActForQuery): Promise<boolean>;
};
