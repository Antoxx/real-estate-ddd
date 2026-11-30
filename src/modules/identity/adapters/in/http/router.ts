import type { Router } from 'express';
import { z } from 'zod';
import { documentedRouter } from '../../../../../shared/infra/http/api.ts';
import { idParam, idSchema, parse, snapshotFields, tokenOf } from '../../../../../shared/infra/http/http.ts';
import type { IdentityUseCases } from '../../../application/index.ts';
import type { OpenedSession } from '../../../application/use_cases/sessions.ts';
import type { AccountSnapshot } from '../../../domain/account.ts';

const registerSchema = z.object({ name: z.string(), email: z.string(), password: z.string() });
const logInSchema = z.object({ email: z.string(), password: z.string() });
const accountSchema = z
    .strictObject({
        ...snapshotFields<'Account'>(),
        name: z.string(),
        email: z.string(),
    })
    .meta({ id: 'Account' }) satisfies z.ZodType<AccountSnapshot>;
const sessionSchema = z
    .strictObject({ token: z.string(), accountId: idSchema<'Account'>(), expiresAt: z.string() })
    .meta({ id: 'Session' }) satisfies z.ZodType<OpenedSession>;
const loggedOutSchema = z.strictObject({ status: z.literal('logged_out') });

/** HTTP routes of the context: parses the request, calls a use case, sends the result. */
export function identityRouter(useCases: IdentityUseCases): Router {
    const api = documentedRouter('Accounts');
    api.post(
        '/accounts',
        {
            summary: 'Register an account with a password',
            auth: 'none',
            body: registerSchema,
            status: 201,
            response: accountSchema,
        },
        async (req, res) => {
            res.status(201).json(await useCases.registerAccount(parse(registerSchema, req.body)));
        },
    );
    api.get('/accounts/:id', { summary: 'Get an account', auth: 'none', response: accountSchema }, async (req, res) => {
        res.json(await useCases.getAccount(idParam(req)));
    });
    api.post(
        '/sessions',
        {
            summary: 'Log in: an email and a password for a token to send as `Authorization: Bearer`',
            auth: 'none',
            body: logInSchema,
            status: 201,
            response: sessionSchema,
        },
        async (req, res) => {
            res.status(201).json(await useCases.logIn(parse(logInSchema, req.body)));
        },
    );
    api.post(
        '/sessions/current/revoke',
        { summary: 'Log out: the token of this request stops working at once', response: loggedOutSchema },
        async (_req, res) => {
            await useCases.logOut(tokenOf(res));
            res.json({ status: 'logged_out' });
        },
    );
    return api.router;
}
