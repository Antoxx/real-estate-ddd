import type { AccountId } from '../../shared/kernel/ids.ts';

/** What other modules and the HTTP layer may ask the identity context. */
export type IdentityFacade = {
    accountExists(id: AccountId): Promise<boolean>;
};
