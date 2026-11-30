import { unauthorized } from '../../../../shared/kernel/errors.ts';
import type { AccountId } from '../../../../shared/kernel/ids.ts';
import { Session } from '../../domain/session.ts';
import type { IdentityContext } from '../ports.ts';

export type OpenedSession = {
    /** The secret to send with every request. It is shown once: only its digest is stored. */
    token: string;
    accountId: AccountId;
    /** ISO timestamp. */
    expiresAt: string;
};

/**
 * Logs in with an email and a password. A wrong email and a wrong password get the same answer
 * after the same amount of work, so the answer does not tell which accounts exist.
 */
export const logIn = (ctx: IdentityContext) => {
    // A hash to compare against when there is no account: the work must be done either way.
    // It is made once, ahead of the first login, so that even the first one takes no longer.
    const decoyHash = ctx.hasher.hash('a password nobody has');

    return async (input: { email: string; password: string }): Promise<OpenedSession> => {
        const account = await ctx.accounts.findByEmail(input.email.trim().toLowerCase());
        const passwordHash = account && (await ctx.credentials.findPasswordHash(account.id));
        const isRight = await ctx.hasher.verify(input.password, passwordHash ?? (await decoyHash));
        if (!account || !passwordHash || !isRight) {
            throw unauthorized('Wrong email or password');
        }

        const { token, tokenHash } = ctx.tokens.issue();
        const session = Session.open({
            accountId: account.id,
            tokenHash,
            now: ctx.clock.now(),
            ttlHour: ctx.sessionTtlHour,
        });
        await ctx.sessions.save(session);
        return { token, accountId: account.id, expiresAt: session.expiresAt };
    };
};

/** Whose token this is; null when it proves nothing: unknown, expired or revoked. */
export const authenticate =
    (ctx: IdentityContext) =>
    async (token: string): Promise<AccountId | null> => {
        const session = await ctx.sessions.findByTokenHash(ctx.tokens.digest(token));
        return session?.isActive(ctx.clock.now()) ? session.accountId : null;
    };

/** Ends the session of the token. The token stops working at once; an unknown one is not an error. */
export const logOut =
    (ctx: IdentityContext) =>
    (token: string): Promise<void> =>
        ctx.uow.run(async () => {
            const session = await ctx.sessions.findByTokenHash(ctx.tokens.digest(token));
            if (!session) {
                return;
            }
            session.revoke(ctx.clock.now());
            await ctx.sessions.save(session);
        });
