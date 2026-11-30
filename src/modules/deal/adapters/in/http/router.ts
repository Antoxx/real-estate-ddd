import type { Router } from 'express';
import { z } from 'zod';
import { documentedRouter } from '../../../../../shared/infra/http/api.ts';
import {
    actorOf,
    dateSchema,
    idParam,
    idSchema,
    moneyOutSchema,
    parse,
    snapshotFields,
} from '../../../../../shared/infra/http/http.ts';
import { asId } from '../../../../../shared/kernel/ids.ts';
import type { DealUseCases } from '../../../application/index.ts';
import type { DealSnapshot } from '../../../domain/deal.ts';

const applySchema = z.object({
    listingId: z.string(),
    lease: z.object({ startDate: dateSchema, months: z.number().int().positive() }).optional(),
});
const dealSchema = z
    .strictObject({
        ...snapshotFields<'Deal'>(),
        listingId: idSchema<'Listing'>(),
        propertyId: idSchema<'Property'>(),
        applicantId: idSchema<'Account'>(),
        terms: z.discriminatedUnion('kind', [
            z.strictObject({ kind: z.literal('purchase'), price: moneyOutSchema }),
            z.strictObject({
                kind: z.literal('lease'),
                monthlyRent: moneyOutSchema,
                deposit: moneyOutSchema,
                startDate: dateSchema,
                months: z.number().int(),
            }),
        ]),
        status: z.enum(['applied', 'terms_agreed', 'signing', 'signed', 'closing', 'closed', 'rejected', 'cancelled']),
        signingStartedAt: z.string().nullable(),
        signingFailure: z.string().nullable(),
        signingAttempt: z.number().int(),
        closingFailure: z.string().nullable(),
    })
    .meta({ id: 'Deal' }) satisfies z.ZodType<DealSnapshot>;

/** HTTP routes of the context: parses the request, calls a use case, sends the result. */
export function dealRouter(useCases: DealUseCases): Router {
    const api = documentedRouter('Deals');
    api.post(
        '/deals',
        {
            summary: 'Apply to buy or to lease on the terms of a listing',
            body: applySchema,
            status: 201,
            response: dealSchema,
        },
        async (req, res) => {
            const body = parse(applySchema, req.body);
            res.status(201).json(
                await useCases.applyForDeal(actorOf(res), { ...body, listingId: asId(body.listingId) }),
            );
        },
    );
    api.get('/deals/:id', { summary: 'Get a deal; its parties only', response: dealSchema }, async (req, res) => {
        res.json(await useCases.getDeal(actorOf(res), idParam(req)));
    });
    const actions = {
        agree: { useCase: useCases.agreeTerms, summary: "The owner's side accepts the application" },
        sign: {
            useCase: useCases.signDeal,
            summary: 'The applicant signs. A lease answers `signing`; the outcome shows in the deal later',
        },
        close: {
            useCase: useCases.closeDeal,
            summary:
                "The owner's side confirms the handover. Answers `closing`; the deal is closed once the applicant is charged",
        },
        withdraw: { useCase: useCases.withdrawFromDeal, summary: 'Either side walks away before signing' },
    };
    for (const [path, { useCase, summary }] of Object.entries(actions)) {
        api.post(`/deals/:id/${path}`, { summary, response: dealSchema }, async (req, res) => {
            res.json(await useCase(actorOf(res), idParam(req)));
        });
    }
    return api.router;
}
