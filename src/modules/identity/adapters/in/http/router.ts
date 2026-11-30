import type { Router } from 'express';
import { z } from 'zod';
import { documentedRouter } from '../../../../../shared/infra/http/api.ts';
import { idParam, parse, snapshotFields } from '../../../../../shared/infra/http/http.ts';
import type { IdentityUseCases } from '../../../application/index.ts';
import type { AccountSnapshot } from '../../../domain/account.ts';

const registerSchema = z.object({ name: z.string(), email: z.string() });
const accountSchema = z
    .strictObject({
        ...snapshotFields<'Account'>(),
        name: z.string(),
        email: z.string(),
    })
    .meta({ id: 'Account' }) satisfies z.ZodType<AccountSnapshot>;

/** HTTP routes of the context: parses the request, calls a use case, sends the result. */
export function identityRouter(useCases: IdentityUseCases): Router {
    const api = documentedRouter('Accounts');
    api.post(
        '/accounts',
        { summary: 'Register an account', auth: 'none', body: registerSchema, status: 201, response: accountSchema },
        async (req, res) => {
            res.status(201).json(await useCases.registerAccount(parse(registerSchema, req.body)));
        },
    );
    api.get('/accounts/:id', { summary: 'Get an account', auth: 'none', response: accountSchema }, async (req, res) => {
        res.json(await useCases.getAccount(idParam(req)));
    });
    return api.router;
}
