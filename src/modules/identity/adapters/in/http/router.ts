import { Router } from 'express';
import { z } from 'zod';
import { idParam, parse } from '../../../../../shared/infra/http/http.ts';
import type { IdentityUseCases } from '../../../application/index.ts';

const registerSchema = z.object({ name: z.string(), email: z.string() });

/** HTTP routes of the context: parses the request, calls a use case, sends the result. */
export function identityRouter(useCases: IdentityUseCases): Router {
    const router = Router();
    router.post('/accounts', async (req, res) => {
        res.status(201).json(await useCases.registerAccount(parse(registerSchema, req.body)));
    });
    router.get('/accounts/:id', async (req, res) => {
        res.json(await useCases.getAccount(idParam(req)));
    });
    return router;
}
