import { Router, type RequestHandler } from 'express';
import type { z } from 'zod';

export type Auth = 'account' | 'none' | 'ops';

/** What a route promises: enough to register it, to describe it and to check an answer against it. */
export type RouteSpec = {
    summary: string;
    /** Whose credentials the route needs; an account by default. */
    auth?: Auth;
    query?: z.ZodType;
    body?: z.ZodType;
    /** The status of a successful answer; 200 by default. */
    status?: number;
    response: z.ZodType;
};

export type RouteDoc = Required<Pick<RouteSpec, 'summary' | 'auth' | 'status' | 'response'>> &
    Pick<RouteSpec, 'query' | 'body'> & {
        method: 'get' | 'post';
        /** In the Express form: `/listings/:id`. */
        path: string;
        tag: string;
    };

const docsOfRouters = new WeakMap<Router, RouteDoc[]>();

/**
 * A router whose routes are declared once, for Express and for the description of the API at the
 * same time. A route cannot exist without a description, and a description cannot outlive its route.
 */
export function documentedRouter(tag: string) {
    const router = Router();
    const docs: RouteDoc[] = [];
    docsOfRouters.set(router, docs);

    const declare =
        (method: RouteDoc['method']) =>
        (path: string, spec: RouteSpec, handler: RequestHandler): void => {
            docs.push({ ...spec, method, path, tag, auth: spec.auth ?? 'account', status: spec.status ?? 200 });
            router[method](path, handler);
        };

    return { router, get: declare('get'), post: declare('post') };
}

/** The descriptions of the routes of a router made by `documentedRouter`; none for any other router. */
export const apiDocsOf = (router: Router): RouteDoc[] => docsOfRouters.get(router) ?? [];
