import { Router } from 'express';
import { z } from 'zod';
import { actorOf, dateSchema, idParam, offerTypeSchema, parse } from '../../../../../shared/infra/http/http.ts';
import { asId } from '../../../../../shared/kernel/ids.ts';
import type { AgencyUseCases } from '../../../application/index.ts';

const foundSchema = z.object({ name: z.string() });
const addAgentSchema = z.object({ agentId: z.string() });
const grantSchema = z.object({
    propertyId: z.string(),
    agencyId: z.string(),
    offerTypes: z.array(offerTypeSchema),
    validUntil: dateSchema,
});

/** HTTP routes of the context: parses the request, calls a use case, sends the result. */
export function agencyRouter(useCases: AgencyUseCases): Router {
    const router = Router();
    router.post('/agencies', async (req, res) => {
        res.status(201).json(await useCases.foundAgency(actorOf(res), parse(foundSchema, req.body)));
    });
    router.post('/agencies/:id/agents', async (req, res) => {
        const { agentId } = parse(addAgentSchema, req.body);
        res.json(await useCases.addAgent(actorOf(res), { agencyId: idParam(req), agentId: asId(agentId) }));
    });
    router.post('/mandates', async (req, res) => {
        const body = parse(grantSchema, req.body);
        res.status(201).json(
            await useCases.grantMandate(actorOf(res), {
                ...body,
                propertyId: asId(body.propertyId),
                agencyId: asId(body.agencyId),
            }),
        );
    });
    router.post('/mandates/:id/revoke', async (req, res) => {
        res.json(await useCases.revokeMandate(actorOf(res), idParam(req)));
    });
    return router;
}
