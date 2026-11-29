import { Router } from 'express';
import { z } from 'zod';
import {
    actorOf,
    idParam,
    moneySchema,
    offerTypeSchema,
    parse,
    propertyKindSchema,
} from '../../../../../shared/infra/http/http.ts';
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
const createSchema = z.object({ propertyId: z.string(), offer: offerSchema });
const searchSchema = z
    .object({
        offer_type: offerTypeSchema.optional(),
        property_kind: propertyKindSchema.optional(),
        max_price: z.coerce.number().int().nonnegative().optional(),
    })
    .transform((query) => ({
        offerType: query.offer_type,
        propertyKind: query.property_kind,
        maxPrice: query.max_price,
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
