import type { Router } from 'express';
import { z } from 'zod';
import { documentedRouter } from '../../../../../shared/infra/http/api.ts';
import {
    actorOf,
    dateSchema,
    idParam,
    idSchema,
    offerTypeSchema,
    parse,
    snapshotFields,
} from '../../../../../shared/infra/http/http.ts';
import { asId } from '../../../../../shared/kernel/ids.ts';
import type { AgencyUseCases } from '../../../application/index.ts';
import type { AgencySnapshot } from '../../../domain/agency.ts';
import type { MandateSnapshot } from '../../../domain/mandate.ts';

const foundSchema = z.object({ name: z.string() });
const addAgentSchema = z.object({ agentId: z.string() });
const grantSchema = z.object({
    propertyId: z.string(),
    agencyId: z.string(),
    offerTypes: z.array(offerTypeSchema),
    validUntil: dateSchema,
});
const agencySchema = z
    .strictObject({
        ...snapshotFields<'Agency'>(),
        name: z.string(),
        directorId: idSchema<'Account'>(),
        agentIds: z.array(idSchema<'Account'>()),
    })
    .meta({ id: 'Agency' }) satisfies z.ZodType<AgencySnapshot>;
const mandateSchema = z
    .strictObject({
        ...snapshotFields<'Mandate'>(),
        propertyId: idSchema<'Property'>(),
        grantedBy: idSchema<'Account'>(),
        agencyId: idSchema<'Agency'>(),
        offerTypes: z.array(offerTypeSchema),
        validUntil: dateSchema,
        isRevoked: z.boolean(),
    })
    .meta({ id: 'Mandate' }) satisfies z.ZodType<MandateSnapshot>;

/** HTTP routes of the context: parses the request, calls a use case, sends the result. */
export function agencyRouter(useCases: AgencyUseCases): Router {
    const api = documentedRouter('Agencies');
    api.post(
        '/agencies',
        {
            summary: 'Found an agency; the caller becomes its director',
            body: foundSchema,
            status: 201,
            response: agencySchema,
        },
        async (req, res) => {
            res.status(201).json(await useCases.foundAgency(actorOf(res), parse(foundSchema, req.body)));
        },
    );
    api.post(
        '/agencies/:id/agents',
        { summary: 'Add an agent to the agency; director only', body: addAgentSchema, response: agencySchema },
        async (req, res) => {
            const { agentId } = parse(addAgentSchema, req.body);
            res.json(await useCases.addAgent(actorOf(res), { agencyId: idParam(req), agentId: asId(agentId) }));
        },
    );
    api.post(
        '/mandates',
        {
            summary: 'Let an agency offer a property; owner only',
            body: grantSchema,
            status: 201,
            response: mandateSchema,
        },
        async (req, res) => {
            const body = parse(grantSchema, req.body);
            res.status(201).json(
                await useCases.grantMandate(actorOf(res), {
                    ...body,
                    propertyId: asId(body.propertyId),
                    agencyId: asId(body.agencyId),
                }),
            );
        },
    );
    api.post('/mandates/:id/revoke', { summary: 'Revoke a mandate', response: mandateSchema }, async (req, res) => {
        res.json(await useCases.revokeMandate(actorOf(res), idParam(req)));
    });
    return api.router;
}
