import type { IdentityContext } from './ports.ts';
import { getAccount } from './use_cases/get_account.ts';
import { registerAccount } from './use_cases/register_account.ts';
import { authenticate, logIn, logOut } from './use_cases/sessions.ts';

/** Binds every use case of the context to its ports. */
export const identityUseCases = (ctx: IdentityContext) => ({
    registerAccount: registerAccount(ctx),
    getAccount: getAccount(ctx),
    logIn: logIn(ctx),
    authenticate: authenticate(ctx),
    logOut: logOut(ctx),
});
export type IdentityUseCases = ReturnType<typeof identityUseCases>;
