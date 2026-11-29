import type { ErrorRequestHandler, Request, RequestHandler, Response } from 'express';
import { z } from 'zod';
import type { Actor } from '../../application/ports.ts';
import { DomainError, unauthorized, type ErrorKind } from '../../kernel/errors.ts';
import { asId, type AccountId, type Id } from '../../kernel/ids.ts';
import { OFFER_TYPES, PROPERTY_KINDS } from '../../kernel/published_language.ts';

export type AccountVerifier = {
    accountExists(id: AccountId): Promise<boolean>;
};

/**
 * Authentication stub: the caller names their account in the X-Account-Id header.
 * Replace this middleware to switch to real authentication; nothing else changes.
 */
export const actorMiddleware =
    (accounts: AccountVerifier): RequestHandler =>
    async (req, res, next) => {
        const header = req.header('x-account-id');
        if (header) {
            const accountId = asId<'Account'>(header);
            if (!(await accounts.accountExists(accountId))) {
                throw unauthorized('Unknown account');
            }
            res.locals.actor = { accountId } satisfies Actor;
        }
        next();
    };

/** The authenticated caller of the request, or `unauthorized`. */
export function actorOf(res: Response): Actor {
    const actor = res.locals.actor as Actor | undefined;
    if (!actor) {
        throw unauthorized('X-Account-Id header is required');
    }
    return actor;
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

export const moneySchema = z.object({
    amount: z.number().int().nonnegative(),
    currency: z.string().regex(/^[A-Z]{3}$/),
});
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
export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof DomainError) {
        res.status(STATUS[error.kind]).json({ error: { code: error.code, message: error.message } });
        return;
    }
    console.error(error);
    res.status(500).json({ error: { code: 'internal_error', message: 'Internal server error' } });
};
