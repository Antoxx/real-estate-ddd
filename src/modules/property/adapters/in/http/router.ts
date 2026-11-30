import type { Router } from 'express';
import { z } from 'zod';
import { documentedRouter } from '../../../../../shared/infra/http/api.ts';
import { actorOf, idParam, idSchema, parse, snapshotFields } from '../../../../../shared/infra/http/http.ts';
import type { PropertyUseCases } from '../../../application/index.ts';
import type { PropertySnapshot } from '../../../domain/property.ts';

const area = z.number().positive();
/** The same shapes for a request and for an answer; only an answer refuses fields it does not know. */
const shapes = (object: typeof z.object | typeof z.strictObject) => {
    const details = z.discriminatedUnion('kind', [
        object({
            kind: z.literal('apartment'),
            areaM2: area,
            rooms: z.number().int(),
            floor: z.number().int(),
            totalFloors: z.number().int(),
        }),
        object({
            kind: z.literal('house'),
            areaM2: area,
            landAreaM2: z.number(),
            floors: z.number().int(),
            bedrooms: z.number().int(),
        }),
        object({
            kind: z.literal('land'),
            areaM2: area,
            purpose: z.enum(['residential', 'agricultural', 'commercial']),
        }),
        object({ kind: z.literal('garage'), areaM2: area, type: z.enum(['garage', 'parking_space']) }),
        object({
            kind: z.literal('commercial'),
            areaM2: area,
            purpose: z.enum(['office', 'retail', 'warehouse', 'other']),
        }),
    ]);
    const address = object({
        country: z.string(),
        city: z.string(),
        street: z.string(),
        building: z.string(),
        unit: z.string().optional(),
    });
    return { details, address };
};

const registerSchema = z.object(shapes(z.object));
const propertySchema = z
    .strictObject({
        ...snapshotFields<'Property'>(),
        ownerId: idSchema<'Account'>(),
        ...shapes(z.strictObject),
    })
    .meta({ id: 'Property' }) satisfies z.ZodType<PropertySnapshot>;

/** HTTP routes of the context: parses the request, calls a use case, sends the result. */
export function propertyRouter(useCases: PropertyUseCases): Router {
    const api = documentedRouter('Properties');
    api.post(
        '/properties',
        { summary: 'Register a property', body: registerSchema, status: 201, response: propertySchema },
        async (req, res) => {
            const input = parse(registerSchema, req.body);
            res.status(201).json(await useCases.registerProperty(actorOf(res), input));
        },
    );
    api.get(
        '/properties/:id',
        { summary: 'Get a property', auth: 'none', response: propertySchema },
        async (req, res) => {
            res.json(await useCases.getProperty(idParam(req)));
        },
    );
    return api.router;
}
