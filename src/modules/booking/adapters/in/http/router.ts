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
import type { BookingUseCases } from '../../../application/index.ts';
import type { BookingSnapshot } from '../../../domain/booking.ts';

const requestSchema = z.object({ listingId: z.string(), from: dateSchema, to: dateSchema });
const bookingSchema = z
    .strictObject({
        ...snapshotFields<'Booking'>(),
        listingId: idSchema<'Listing'>(),
        guestId: idSchema<'Account'>(),
        range: z.strictObject({ from: dateSchema, to: dateSchema }),
        total: moneyOutSchema,
        status: z.enum([
            'requested',
            'awaiting_payment',
            'confirmed',
            'rejected',
            'cancelled',
            'expired',
            'payment_failed',
        ]),
        holdExpiresAt: z.string().nullable(),
        refund: moneyOutSchema.nullable(),
        paymentFailure: z.string().nullable(),
    })
    .meta({ id: 'Booking' }) satisfies z.ZodType<BookingSnapshot>;

/** HTTP routes of the context: parses the request, calls a use case, sends the result. */
export function bookingRouter(useCases: BookingUseCases): Router {
    const api = documentedRouter('Bookings');
    api.post(
        '/bookings',
        {
            summary: 'Ask for dates; confirmed and paid at once, or held until the host answers',
            body: requestSchema,
            status: 201,
            response: bookingSchema,
        },
        async (req, res) => {
            const body = parse(requestSchema, req.body);
            res.status(201).json(
                await useCases.requestBooking(actorOf(res), { ...body, listingId: asId(body.listingId) }),
            );
        },
    );
    api.get(
        '/bookings/:id',
        { summary: 'Get a booking; the guest and the host only', response: bookingSchema },
        async (req, res) => {
            res.json(await useCases.getBooking(actorOf(res), idParam(req)));
        },
    );
    for (const decision of ['confirm', 'reject'] as const) {
        api.post(
            `/bookings/:id/${decision}`,
            { summary: `The host answers a request: ${decision}`, response: bookingSchema },
            async (req, res) => {
                res.json(await useCases.decideBooking(actorOf(res), idParam(req), decision));
            },
        );
    }
    api.post(
        '/bookings/:id/cancel',
        { summary: 'Call a stay off; the answer tells what goes back to the guest', response: bookingSchema },
        async (req, res) => {
            res.json(await useCases.cancelBooking(actorOf(res), idParam(req)));
        },
    );
    return api.router;
}
