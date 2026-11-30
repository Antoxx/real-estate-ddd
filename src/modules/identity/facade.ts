import type { AccountId } from '../../shared/kernel/ids.ts';

/** What other modules and the HTTP layer may ask the identity context. */
export type IdentityFacade = {
    /** Whose token this is; null when it proves nothing. */
    authenticate(token: string): Promise<AccountId | null>;
};
