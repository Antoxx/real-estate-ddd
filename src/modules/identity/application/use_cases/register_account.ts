import { conflict } from '../../../../shared/kernel/errors.ts';
import { Account, type AccountSnapshot } from '../../domain/account.ts';
import { assertAcceptablePassword } from '../../domain/password.ts';
import type { IdentityContext } from '../ports.ts';

/** Registers an account with the password it will log in with; an email belongs to one account. */
export const registerAccount =
    (ctx: IdentityContext) =>
    async (input: { name: string; email: string; password: string }): Promise<AccountSnapshot> => {
        const account = Account.register(input);
        assertAcceptablePassword(input.password);
        // Hashing is slow on purpose, so it stays outside of the transaction.
        const passwordHash = await ctx.hasher.hash(input.password);

        return ctx.uow.run(async () => {
            if (await ctx.accounts.findByEmail(account.email)) {
                throw conflict('email_taken', `An account with email ${account.email} already exists`);
            }
            await ctx.accounts.save(account);
            await ctx.credentials.setPasswordHash(account.id, passwordHash);
            return account.toSnapshot();
        });
    };
