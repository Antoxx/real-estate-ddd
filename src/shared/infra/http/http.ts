import { randomUUID } from 'node:crypto';
import type { ErrorRequestHandler, Request, RequestHandler, Response } from 'express';
import { z } from 'zod';
import type { Actor, Clock, Logger } from '../../application/ports.ts';
import { DomainError, unauthorized, type ErrorKind } from '../../kernel/errors.ts';
import { asId, type AccountId, type Id } from '../../kernel/ids.ts';
import { OFFER_TYPES, PROPERTY_KINDS } from '../../kernel/published_language.ts';
import { logContext } from '../logging/log_context.ts';

export type Authenticator = {
    /** Whose token this is; null when it proves nothing. */
    authenticate(token: string): Promise<AccountId | null>;
};

/** Opens the log context of a request and writes one record when the response is sent. */
export const requestLogMiddleware =
    (logger: Logger, clock: Clock): RequestHandler =>
    (req, res, next) => {
        const startedAt = clock.now().getTime();
        logContext.run({ requestId: randomUUID() }, () => {
            res.on('finish', () => {
                logger.info('Request handled', {
                    method: req.method,
                    // The route pattern, not the URL: ids in the path would make every record unique.
                    path: typeof req.route?.path === 'string' ? req.route.path : undefined,
                    status: res.statusCode,
                    durationMs: clock.now().getTime() - startedAt,
                });
            });
            next();
        });
    };

const BEARER = /^Bearer (\S+)$/;

/**
 * Finds out who makes the request from the `Authorization: Bearer <token>` header. A request
 * without the header goes on anonymously: whether that is allowed is up to the route. A header
 * that proves nothing is refused at once, whatever the route.
 */
export const actorMiddleware =
    (authenticator: Authenticator): RequestHandler =>
    async (req, res, next) => {
        const header = req.header('authorization');
        if (header !== undefined) {
            const token = BEARER.exec(header)?.[1];
            const accountId = token ? await authenticator.authenticate(token) : null;
            if (!token || !accountId) {
                throw unauthorized('The token is not valid or has expired');
            }
            res.locals.actor = { accountId } satisfies Actor;
            res.locals.token = token;
            logContext.add({ accountId });
        }
        next();
    };

/** The authenticated caller of the request, or `unauthorized`. */
export function actorOf(res: Response): Actor {
    const actor = res.locals.actor as Actor | undefined;
    if (!actor) {
        throw unauthorized('Log in and send the token in the Authorization header');
    }
    return actor;
}

/** The token the request was authenticated with, or `unauthorized`. */
export function tokenOf(res: Response): string {
    actorOf(res);
    return res.locals.token as string;
}

/** Reads a path parameter as a typed id. */
export const idParam = <T extends string>(req: Request, name = 'id'): Id<T> => asId<T>(String(req.params[name]));

/** Validates untrusted input at the boundary; a failure becomes a `validation` error. */
export function parse<T>(schema: z.ZodType<T>, data: unknown): T {
    const result = schema.safeParse(data);
    if (!result.success) {
        throw new DomainError('validation', 'invalid_request', z.prettifyError(result.error));
    }
    return result.data;
}

/** An id in a response. The brand exists only for the compiler; on the wire it is a string. */
export const idSchema = <T extends string>() => z.string() as unknown as z.ZodType<Id<T>>;

/** What every aggregate snapshot starts with. */
export const snapshotFields = <T extends string>() => ({ id: idSchema<T>(), version: z.number().int() });

/** The body of every refused request. */
export const errorSchema = z
    .strictObject({ error: z.strictObject({ code: z.string(), message: z.string() }) })
    .meta({ id: 'Error' });

export const moneySchema = z.object({
    amount: z.number().int().nonnegative(),
    currency: z.string().regex(/^[A-Z]{3}$/),
});
/** Money in a response: nothing but the two fields. */
export const moneyOutSchema = z.strictObject({ amount: z.number().int(), currency: z.string() }).meta({ id: 'Money' });
export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const offerTypeSchema = z.enum(OFFER_TYPES);
export const propertyKindSchema = z.enum(PROPERTY_KINDS);

const STATUS: Record<ErrorKind, number> = {
    validation: 400,
    unauthorized: 401,
    forbidden: 403,
    not_found: 404,
    conflict: 409,
};

/** Maps a DomainError to an HTTP status. Anything else is logged and hidden behind a 500. */
export const errorHandler =
    (logger: Logger): ErrorRequestHandler =>
    (error, _req, res, _next) => {
        if (error instanceof DomainError) {
            res.status(STATUS[error.kind]).json({ error: { code: error.code, message: error.message } });
            return;
        }
        // A body express.json() could not parse is the caller's mistake, not ours.
        if ((error as { type?: string }).type === 'entity.parse.failed') {
            res.status(400).json({ error: { code: 'invalid_request', message: 'Malformed JSON body' } });
            return;
        }
        logger.error('Request failed', { error });
        res.status(500).json({ error: { code: 'internal_error', message: 'Internal server error' } });
    };
