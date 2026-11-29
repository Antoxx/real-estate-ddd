import { Router } from 'express';
import { z } from 'zod';
import { actorOf, idParam, parse } from '../../../../../shared/infra/http/http.ts';
import type { PropertyUseCases } from '../../../application/index.ts';

const area = z.number().positive();
const detailsSchema = z.discriminatedUnion('kind', [
    z.object({
        kind: z.literal('apartment'),
        areaM2: area,
        rooms: z.number().int(),
        floor: z.number().int(),
        totalFloors: z.number().int(),
    }),
    z.object({
        kind: z.literal('house'),
        areaM2: area,
        landAreaM2: z.number(),
        floors: z.number().int(),
        bedrooms: z.number().int(),
    }),
    z.object({
        kind: z.literal('land'),
        areaM2: area,
        purpose: z.enum(['residential', 'agricultural', 'commercial']),
    }),
    z.object({ kind: z.literal('garage'), areaM2: area, type: z.enum(['garage', 'parking_space']) }),
    z.object({
        kind: z.literal('commercial'),
        areaM2: area,
        purpose: z.enum(['office', 'retail', 'warehouse', 'other']),
    }),
]);

const registerSchema = z.object({
    address: z.object({
        country: z.string(),
        city: z.string(),
        street: z.string(),
        building: z.string(),
        unit: z.string().optional(),
    }),
    details: detailsSchema,
});

/** HTTP routes of the context: parses the request, calls a use case, sends the result. */
export function propertyRouter(useCases: PropertyUseCases): Router {
    const router = Router();
    router.post('/properties', async (req, res) => {
        const input = parse(registerSchema, req.body);
        res.status(201).json(await useCases.registerProperty(actorOf(res), input));
    });
    router.get('/properties/:id', async (req, res) => {
        res.json(await useCases.getProperty(idParam(req)));
    });
    return router;
}
