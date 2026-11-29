import { notFound } from '../../../../shared/kernel/errors.ts';
import type { AccountId } from '../../../../shared/kernel/ids.ts';
import type { AccountSnapshot } from '../../domain/account.ts';
import type { IdentityContext } from '../ports.ts';

/** Returns an account or `not_found`. */
export const getAccount =
    (ctx: IdentityContext) =>
    async (id: AccountId): Promise<AccountSnapshot> => {
        const account = await ctx.accounts.findById(id);
        if (!account) {
            throw notFound('Account', id);
        }
        return account.toSnapshot();
    };
