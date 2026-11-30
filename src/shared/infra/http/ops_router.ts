import { timingSafeEqual } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { notFound, unauthorized } from '../../kernel/errors.ts';
import type { OutboxRelay } from '../events/outbox_relay.ts';
import { parse } from './http.ts';

const MAX_DEAD_PAGE = 100;
const deadQuerySchema = z.object({ limit: z.coerce.number().int().min(1).max(MAX_DEAD_PAGE).default(20) });

/** Lets a request through only with the operator's token; the comparison does not leak its length or content by timing. */
const requireToken =
    (token: string): RequestHandler =>
    (req, _res, next) => {
        const given = Buffer.from(req.header('x-ops-token') ?? '');
        const expected = Buffer.from(token);
        if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
            throw unauthorized('A valid X-Ops-Token header is required');
        }
        next();
    };

/**
 * Routes for whoever runs the service, not for its users: what the outbox holds, what it gave up
 * on, and a way to put a given-up event back. They expose the content of events, so they exist
 * only when a token is configured and answer only to it.
 */
export function opsRouter(outbox: OutboxRelay, token: string): Router {
    const router = Router();
    router.use('/ops', requireToken(token));
    router.get('/ops/outbox', async (_req, res) => {
        res.json(await outbox.inspect());
    });
    router.get('/ops/outbox/dead', async (req, res) => {
        const { limit } = parse(deadQuerySchema, req.query);
        res.json(await outbox.listDead(limit));
    });
    router.post('/ops/outbox/dead/:id/retry', async (req, res) => {
        const id = String(req.params.id);
        if (!(await outbox.retryDead(id))) {
            throw notFound('Given-up event', id);
        }
        res.json({ id, status: 'pending' });
    });
    return router;
}
