import { conflict } from '../../../../shared/kernel/errors.ts';
import { Account, type AccountSnapshot } from '../../domain/account.ts';
import type { IdentityContext } from '../ports.ts';

/** Registers an account; an email belongs to one account. */
export const registerAccount =
    (ctx: IdentityContext) =>
    async (input: { name: string; email: string }): Promise<AccountSnapshot> => {
        const account = Account.register(input);
        if (await ctx.accounts.findByEmail(account.email)) {
            throw conflict('email_taken', `An account with email ${account.email} already exists`);
        }
        await ctx.accounts.save(account);
        return account.toSnapshot();
    };
