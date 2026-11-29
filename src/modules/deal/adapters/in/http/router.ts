import { Router } from 'express';
import { z } from 'zod';
import { actorOf, dateSchema, idParam, parse } from '../../../../../shared/infra/http/http.ts';
import { asId } from '../../../../../shared/kernel/ids.ts';
import type { DealUseCases } from '../../../application/index.ts';

const applySchema = z.object({
    listingId: z.string(),
    lease: z.object({ startDate: dateSchema, months: z.number().int().positive() }).optional(),
});

/** HTTP routes of the context: parses the request, calls a use case, sends the result. */
export function dealRouter(useCases: DealUseCases): Router {
    const router = Router();
    router.post('/deals', async (req, res) => {
        const body = parse(applySchema, req.body);
        res.status(201).json(await useCases.applyForDeal(actorOf(res), { ...body, listingId: asId(body.listingId) }));
    });
    router.get('/deals/:id', async (req, res) => {
        res.json(await useCases.getDeal(actorOf(res), idParam(req)));
    });
    const actions = {
        agree: useCases.agreeTerms,
        sign: useCases.signDeal,
        close: useCases.closeDeal,
        withdraw: useCases.withdrawFromDeal,
    };
    for (const [path, useCase] of Object.entries(actions)) {
        router.post(`/deals/:id/${path}`, async (req, res) => {
            res.json(await useCase(actorOf(res), idParam(req)));
        });
    }
    return router;
}
