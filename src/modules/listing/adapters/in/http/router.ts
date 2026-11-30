import type { Router } from 'express';
import { z } from 'zod';
import { documentedRouter } from '../../../../../shared/infra/http/api.ts';
import {
    actorOf,
    dateSchema,
    idParam,
    idSchema,
    moneyOutSchema,
    moneySchema,
    offerTypeSchema,
    parse,
    propertyKindSchema,
    snapshotFields,
} from '../../../../../shared/infra/http/http.ts';
import { dateRange } from '../../../../../shared/kernel/dates.ts';
import { DomainError } from '../../../../../shared/kernel/errors.ts';
import { asId } from '../../../../../shared/kernel/ids.ts';
import type { Money } from '../../../../../shared/kernel/money.ts';
import type { ListingUseCases } from '../../../application/index.ts';
import { decodeCursor, encodeCursor } from './cursor.ts';
import type { ListingSearchResult } from '../../../application/ports.ts';
import type { ListingSnapshot } from '../../../domain/listing.ts';

/** The same shape for a request and for an answer; only an answer refuses fields it does not know. */
const offerShape = (object: typeof z.object | typeof z.strictObject, money: z.ZodType<Money>) =>
    z.discriminatedUnion('type', [
        object({ type: z.literal('sale'), price: money }),
        object({
            type: z.literal('long_term_rent'),
            monthlyRent: money,
            deposit: money,
            minTermMonths: z.number().int(),
        }),
        object({
            type: z.literal('short_term_rent'),
            nightlyRate: money,
            minNights: z.number().int(),
            bookingMode: z.enum(['instant', 'request']),
        }),
    ]);
const offerSchema = offerShape(z.object, moneySchema);
const listingSchema = z
    .strictObject({
        ...snapshotFields<'Listing'>(),
        propertyId: idSchema<'Property'>(),
        propertyKind: propertyKindSchema,
        publishedBy: idSchema<'Account'>(),
        offer: offerShape(z.strictObject, moneyOutSchema),
        status: z.enum(['draft', 'published', 'suspended', 'closed']),
    })
    .meta({ id: 'Listing' }) satisfies z.ZodType<ListingSnapshot>;
/** A page of results as the client gets it: the place of the next page is an opaque cursor. */
type SearchPage = Pick<ListingSearchResult, 'items' | 'total'> & { nextCursor: string | null };

const searchResultSchema = z
    .strictObject({
        items: z.array(
            z.strictObject({
                id: idSchema<'Listing'>(),
                propertyId: idSchema<'Property'>(),
                propertyKind: propertyKindSchema,
                offerType: offerTypeSchema,
                price: moneyOutSchema,
                address: z.strictObject({
                    country: z.string(),
                    city: z.string(),
                    street: z.string(),
                    building: z.string(),
                }),
                minNights: z.number().int().nullable(),
            }),
        ),
        total: z.number().int(),
        nextCursor: z.string().nullable(),
    })
    .meta({ id: 'ListingSearchResult' }) satisfies z.ZodType<SearchPage>;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

const createSchema = z.object({ propertyId: z.string(), offer: offerSchema });
const searchSchema = z
    .object({
        offer_type: offerTypeSchema.optional(),
        property_kind: propertyKindSchema.optional(),
        currency: z
            .string()
            .regex(/^[A-Z]{3}$/)
            .optional(),
        max_price: z.coerce.number().int().nonnegative().optional(),
        city: z.string().trim().min(1).optional(),
        available_from: dateSchema.optional(),
        available_to: dateSchema.optional(),
        limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
        after: z.string().min(1).optional(),
    })
    .refine((query) => !query.available_from === !query.available_to, {
        message: 'available_from and available_to go together',
    })
    .refine((query) => query.max_price === undefined || query.currency !== undefined, {
        message: 'max_price is an amount of money: it needs currency',
    })
    .transform((query) => ({
        stay:
            query.available_from && query.available_to
                ? dateRange(query.available_from, query.available_to)
                : undefined,
        offerType: query.offer_type,
        propertyKind: query.property_kind,
        currency: query.currency,
        maxPrice:
            query.max_price !== undefined && query.currency
                ? { amount: query.max_price, currency: query.currency }
                : undefined,
        city: query.city,
        limit: query.limit,
        after: query.after === undefined ? undefined : decodeCursor(query.after),
    }));

/** HTTP routes of the context: parses the request, calls a use case, sends the result. */
export function listingRouter(useCases: ListingUseCases): Router {
    const api = documentedRouter('Listings');
    api.post(
        '/listings',
        { summary: 'Create a draft listing for a property', body: createSchema, status: 201, response: listingSchema },
        async (req, res) => {
            const body = parse(createSchema, req.body);
            res.status(201).json(
                await useCases.createListing(actorOf(res), { ...body, propertyId: asId(body.propertyId) }),
            );
        },
    );
    api.get(
        '/listings',
        {
            summary:
                'Search published listings, by currency and then cheapest first. With dates: short-term listings free for the stay',
            auth: 'none',
            query: searchSchema,
            response: searchResultSchema,
        },
        async (req, res) => {
            if ('offset' in req.query) {
                // Ignoring it would quietly serve the first page again and again.
                throw new DomainError(
                    'validation',
                    'invalid_request',
                    'offset is gone: pass the nextCursor of a page as `after` to get the next one',
                );
            }
            const { items, total, next } = await useCases.searchListings(parse(searchSchema, req.query));
            const page: SearchPage = { items, total, nextCursor: next && encodeCursor(next) };
            res.json(page);
        },
    );
    api.get('/listings/:id', { summary: 'Get a listing', auth: 'none', response: listingSchema }, async (req, res) => {
        res.json(await useCases.getListing(idParam(req)));
    });
    for (const action of ['publish', 'suspend', 'close'] as const) {
        api.post(
            `/listings/:id/${action}`,
            { summary: `The owner or an agent with a mandate: ${action} the listing`, response: listingSchema },
            async (req, res) => {
                res.json(await useCases.changeListingStatus(actorOf(res), idParam(req), action));
            },
        );
    }
    return api.router;
}
