import { Router } from 'express';
import { z } from 'zod';
import {
    actorOf,
    dateSchema,
    idParam,
    moneySchema,
    offerTypeSchema,
    parse,
    propertyKindSchema,
} from '../../../../../shared/infra/http/http.ts';
import { dateRange } from '../../../../../shared/kernel/dates.ts';
import { asId } from '../../../../../shared/kernel/ids.ts';
import type { ListingUseCases } from '../../../application/index.ts';

const offerSchema = z.discriminatedUnion('type', [
    z.object({ type: z.literal('sale'), price: moneySchema }),
    z.object({
        type: z.literal('long_term_rent'),
        monthlyRent: moneySchema,
        deposit: moneySchema,
        minTermMonths: z.number().int(),
    }),
    z.object({
        type: z.literal('short_term_rent'),
        nightlyRate: moneySchema,
        minNights: z.number().int(),
        bookingMode: z.enum(['instant', 'request']),
    }),
]);
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

const createSchema = z.object({ propertyId: z.string(), offer: offerSchema });
const searchSchema = z
    .object({
        offer_type: offerTypeSchema.optional(),
        property_kind: propertyKindSchema.optional(),
        max_price: z.coerce.number().int().nonnegative().optional(),
        city: z.string().trim().min(1).optional(),
        available_from: dateSchema.optional(),
        available_to: dateSchema.optional(),
        limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
        offset: z.coerce.number().int().nonnegative().default(0),
    })
    .refine((query) => !query.available_from === !query.available_to, {
        message: 'available_from and available_to go together',
    })
    .transform((query) => ({
        stay:
            query.available_from && query.available_to
                ? dateRange(query.available_from, query.available_to)
                : undefined,
        offerType: query.offer_type,
        propertyKind: query.property_kind,
        maxPrice: query.max_price,
        city: query.city,
        limit: query.limit,
        offset: query.offset,
    }));

/** HTTP routes of the context: parses the request, calls a use case, sends the result. */
export function listingRouter(useCases: ListingUseCases): Router {
    const router = Router();
    router.post('/listings', async (req, res) => {
        const body = parse(createSchema, req.body);
        res.status(201).json(
            await useCases.createListing(actorOf(res), { ...body, propertyId: asId(body.propertyId) }),
        );
    });
    router.get('/listings', async (req, res) => {
        res.json(await useCases.searchListings(parse(searchSchema, req.query)));
    });
    router.get('/listings/:id', async (req, res) => {
        res.json(await useCases.getListing(idParam(req)));
    });
    for (const action of ['publish', 'suspend', 'close'] as const) {
        router.post(`/listings/:id/${action}`, async (req, res) => {
            res.json(await useCases.changeListingStatus(actorOf(res), idParam(req), action));
        });
    }
    return router;
}
