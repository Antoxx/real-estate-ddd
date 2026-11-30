import { timingSafeEqual } from 'node:crypto';
import type { RequestHandler, Router } from 'express';
import { z } from 'zod';
import { notFound, unauthorized } from '../../kernel/errors.ts';
import type { OutboxRelay } from '../events/outbox_relay.ts';
import { documentedRouter } from './api.ts';
import { parse } from './http.ts';

const MAX_DEAD_PAGE = 100;
const outboxStateSchema = z
    .strictObject({
        pending: z.number().int(),
        done: z.number().int(),
        dead: z.number().int(),
        lagSec: z.number().int(),
    })
    .meta({ id: 'OutboxState' });
const deadMessageSchema = z
    .strictObject({
        id: z.string(),
        subscriber: z.string(),
        /** An event of any type: its own fields beside `type`. */
        event: z.looseObject({ type: z.string() }),
        eventVersion: z.number().int(),
        requestId: z.string().nullable(),
        attempts: z.number().int(),
        lastError: z.string().nullable(),
        createdAt: z.string(),
    })
    .meta({ id: 'GivenUpEvent' });
const requeuedSchema = z.strictObject({ id: z.string(), status: z.literal('pending') });
const rebuiltSchema = z
    .strictObject({ listings: z.number().int(), busyDates: z.number().int() })
    .meta({ id: 'SearchRebuilt' });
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

export type Operations = {
    outbox: OutboxRelay;
    /** Builds the search read model anew; tells how many listings and busy dates it has now. */
    rebuildSearch(): Promise<{ listings: number; busyDates: number }>;
};

/**
 * Routes for whoever runs the service, not for its users: what the outbox holds, what it gave up
 * on, a way to put a given-up event back, and a rebuild of the search read model. They expose the content of events, so they exist
 * only when a token is configured and answer only to it.
 */
export function opsRouter({ outbox, rebuildSearch }: Operations, token: string): Router {
    const api = documentedRouter('Operations');
    api.router.use('/ops', requireToken(token));
    api.get(
        '/ops/outbox',
        { summary: 'The size of the outbox and how far it is behind', auth: 'ops', response: outboxStateSchema },
        async (_req, res) => {
            res.json(await outbox.inspect());
        },
    );
    api.get(
        '/ops/outbox/dead',
        {
            summary: 'The events that were given up on, oldest first',
            auth: 'ops',
            query: deadQuerySchema,
            response: z.array(deadMessageSchema),
        },
        async (req, res) => {
            const { limit } = parse(deadQuerySchema, req.query);
            res.json(await outbox.listDead(limit));
        },
    );
    api.post(
        '/ops/outbox/dead/:id/retry',
        { summary: 'Put a given-up event back to be delivered', auth: 'ops', response: requeuedSchema },
        async (req, res) => {
            const id = String(req.params.id);
            if (!(await outbox.retryDead(id))) {
                throw notFound('Given-up event', id);
            }
            res.json({ id, status: 'pending' });
        },
    );
    api.post(
        '/ops/search/rebuild',
        {
            summary: 'Build the search read model anew from the listings and the calendars',
            auth: 'ops',
            response: rebuiltSchema,
        },
        async (_req, res) => {
            res.json(await rebuildSearch());
        },
    );
    return api.router;
}
