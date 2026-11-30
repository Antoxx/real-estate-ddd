import { z } from 'zod';
import type { Auth, RouteDoc } from './api.ts';
import { errorSchema } from './http.ts';

type Json = Record<string, unknown>;

const SECURITY: Record<Auth, Json[]> = {
    account: [{ accountId: [] }],
    ops: [{ opsToken: [] }],
    none: [],
};

/**
 * A zod schema as JSON Schema. A schema that was given a name with `.meta({ id })`, on its own
 * or inside another one, is written once into `named` and referred to from everywhere else.
 */
function jsonSchema(schema: z.ZodType, io: 'input' | 'output', named: Record<string, Json>): Json {
    const text = JSON.stringify(z.toJSONSchema(schema, { io, unrepresentable: 'any' }));
    // zod collects named schemas under `$defs`; in an OpenAPI document they live in components.
    const result = JSON.parse(text.replaceAll('#/$defs/', '#/components/schemas/')) as Json & {
        $defs?: Record<string, Json>;
    };
    Object.assign(named, result.$defs);
    delete result.$defs;
    delete result.$schema;

    // A named schema comes back either as a reference with its definition among `$defs`,
    // or, when zod inlines it, as the definition itself.
    const id = z.globalRegistry.get(schema)?.id;
    if (!id || result.$ref) {
        return result;
    }
    delete result.id;
    named[id] = result;
    return { $ref: `#/components/schemas/${id}` };
}

const content = (schema: Json) => ({ 'application/json': { schema } });

/** `/listings/:id` in Express is `/listings/{id}` in OpenAPI. */
const openApiPath = (path: string) => path.replace(/:(\w+)/g, '{$1}');

function parameters(doc: RouteDoc, named: Record<string, Json>): Json[] {
    const fromPath = [...doc.path.matchAll(/:(\w+)/g)].map(([, name]) => ({
        name,
        in: 'path',
        required: true,
        schema: { type: 'string' },
    }));
    if (!doc.query) {
        return fromPath;
    }
    const { properties = {}, required = [] } = jsonSchema(doc.query, 'input', named) as {
        properties?: Record<string, Json>;
        required?: string[];
    };
    const fromQuery = Object.entries(properties).map(([name, schema]) => ({
        name,
        in: 'query',
        required: required.includes(name),
        schema,
    }));
    return [...fromPath, ...fromQuery];
}

function operation(doc: RouteDoc, named: Record<string, Json>): Json {
    return {
        summary: doc.summary,
        tags: [doc.tag],
        security: SECURITY[doc.auth],
        parameters: parameters(doc, named),
        ...(doc.body
            ? { requestBody: { required: true, content: content(jsonSchema(doc.body, 'input', named)) } }
            : {}),
        responses: {
            [doc.status]: {
                description: 'Success',
                content: content(jsonSchema(doc.response, 'output', named)),
            },
            default: { $ref: '#/components/responses/Refused' },
        },
    };
}

/** Builds the OpenAPI 3.1 document from the routes the application has declared. */
export function buildOpenApi(docs: readonly RouteDoc[], info: { title: string; version: string }): Json {
    const paths: Record<string, Json> = {};
    const schemas: Record<string, Json> = {};
    for (const doc of docs) {
        const path = openApiPath(doc.path);
        paths[path] = { ...paths[path], [doc.method]: operation(doc, schemas) };
    }
    const refused = jsonSchema(errorSchema, 'output', schemas);
    return {
        openapi: '3.1.0',
        info,
        paths,
        components: {
            schemas: Object.fromEntries(Object.entries(schemas).sort(([a], [b]) => a.localeCompare(b))),
            responses: {
                Refused: { description: 'The request was refused; `code` tells why', content: content(refused) },
            },
            securitySchemes: {
                accountId: {
                    type: 'apiKey',
                    in: 'header',
                    name: 'X-Account-Id',
                    description: 'Authentication stub: the id of the account that makes the request.',
                },
                opsToken: {
                    type: 'apiKey',
                    in: 'header',
                    name: 'X-Ops-Token',
                    description: 'The operator token. The /ops routes exist only when it is configured.',
                },
            },
        },
    };
}

/** The description of the route that serves the given request, if the application has declared one. */
export function findRouteDoc(docs: readonly RouteDoc[], method: string, url: string): RouteDoc | undefined {
    const [path = ''] = url.split('?');
    return docs.find(
        (doc) =>
            doc.method === method.toLowerCase() && new RegExp(`^${doc.path.replace(/:(\w+)/g, '[^/]+')}$`).test(path),
    );
}
