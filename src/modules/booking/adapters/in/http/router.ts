import { Router } from 'express';
import { z } from 'zod';
import { actorOf, dateSchema, idParam, parse } from '../../../../../shared/infra/http/http.ts';
import { asId } from '../../../../../shared/kernel/ids.ts';
import type { BookingUseCases } from '../../../application/index.ts';

const requestSchema = z.object({ listingId: z.string(), from: dateSchema, to: dateSchema });

/** HTTP routes of the context: parses the request, calls a use case, sends the result. */
export function bookingRouter(useCases: BookingUseCases): Router {
    const router = Router();
    router.post('/bookings', async (req, res) => {
        const body = parse(requestSchema, req.body);
        res.status(201).json(await useCases.requestBooking(actorOf(res), { ...body, listingId: asId(body.listingId) }));
    });
    router.get('/bookings/:id', async (req, res) => {
        res.json(await useCases.getBooking(actorOf(res), idParam(req)));
    });
    for (const decision of ['confirm', 'reject'] as const) {
        router.post(`/bookings/:id/${decision}`, async (req, res) => {
            res.json(await useCases.decideBooking(actorOf(res), idParam(req), decision));
        });
    }
    router.post('/bookings/:id/cancel', async (req, res) => {
        res.json(await useCases.cancelBooking(actorOf(res), idParam(req)));
    });
    return router;
}
