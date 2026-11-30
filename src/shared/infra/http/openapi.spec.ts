import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { apiDocsOf, documentedRouter } from './api.ts';
import { buildOpenApi, findRouteDoc } from './openapi.ts';

const noteSchema = z.strictObject({ id: z.string(), text: z.string().nullable() }).meta({ id: 'TestNote' });
const createSchema = z.object({ text: z.string() });
const listQuerySchema = z
    .object({ page_size: z.coerce.number().int().default(20), tag: z.string().optional() })
    .transform((query) => ({ pageSize: query.page_size, tag: query.tag }));

function setup() {
    const api = documentedRouter('Notes');
    const handler = () => {};
    api.post('/notes', { summary: 'Write a note', body: createSchema, status: 201, response: noteSchema }, handler);
    api.get(
        '/notes',
        { summary: 'List notes', auth: 'none', query: listQuerySchema, response: z.array(noteSchema) },
        handler,
    );
    api.get('/notes/:id', { summary: 'Read a note', response: noteSchema }, handler);
    api.post('/notes/:id/pin', { summary: 'Pin a note', auth: 'ops', response: noteSchema }, handler);
    const docs = apiDocsOf(api.router);
    const document = buildOpenApi(docs, { title: 'notes', version: '1.0.0' });
    /** The node of the document under the given keys. */
    const at = (...keys: (string | number)[]): unknown =>
        keys.reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], document);
    return { api, docs, at };
}

describe('documented router', () => {
    it('registers every route it describes, and describes every route it registers', () => {
        const { api, docs } = setup();
        const registered = api.router.stack.map((layer) => {
            const { path, methods } = layer.route as unknown as { path: string; methods: Record<string, boolean> };
            return `${Object.keys(methods)[0]} ${path}`;
        });

        expect(docs.map((doc) => `${doc.method} ${doc.path}`)).toEqual(registered);
        expect(docs).toHaveLength(4);
    });

    it('fills in the defaults: an account is required, the answer is 200', () => {
        const { docs } = setup();

        expect(docs.map((doc) => [doc.auth, doc.status])).toEqual([
            ['account', 201],
            ['none', 200],
            ['account', 200],
            ['ops', 200],
        ]);
    });
});

describe('OpenAPI document', () => {
    it('puts routes of one path together and writes path parameters the OpenAPI way', () => {
        const { at } = setup();

        expect(Object.keys(at('paths') as object)).toEqual(['/notes', '/notes/{id}', '/notes/{id}/pin']);
        expect(Object.keys(at('paths', '/notes') as object)).toEqual(['post', 'get']);
        expect(at('paths', '/notes/{id}', 'get', 'parameters')).toEqual([
            { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        ]);
    });

    it('describes the query by what the caller sends, not by what the handler gets', () => {
        const { at } = setup();

        expect(at('paths', '/notes', 'get', 'parameters')).toMatchObject([
            { name: 'page_size', in: 'query', required: false, schema: { default: 20, type: 'integer' } },
            { name: 'tag', in: 'query', required: false, schema: { type: 'string' } },
        ]);
    });

    it('writes a named schema once and refers to it', () => {
        const { at } = setup();
        const ref = { $ref: '#/components/schemas/TestNote' };
        const answer = (method: string, status: number) =>
            at('paths', '/notes', method, 'responses', status, 'content', 'application/json', 'schema');

        expect(answer('post', 201)).toEqual(ref);
        expect(answer('get', 200)).toEqual({ type: 'array', items: ref });
        expect(at('components', 'schemas', 'TestNote')).toEqual({
            type: 'object',
            properties: { id: { type: 'string' }, text: { type: ['string', 'null'] } },
            required: ['id', 'text'],
            additionalProperties: false,
        });
    });

    it('describes the body, the security and the refusal of every route', () => {
        const { at } = setup();
        const body = at('paths', '/notes', 'post', 'requestBody', 'content', 'application/json', 'schema');

        expect(body).toMatchObject({ type: 'object', required: ['text'] });
        expect(at('paths', '/notes', 'post', 'security')).toEqual([{ accountId: [] }]);
        expect(at('paths', '/notes', 'get', 'security')).toEqual([]);
        expect(at('paths', '/notes/{id}/pin', 'post', 'security')).toEqual([{ opsToken: [] }]);
        expect(at('paths', '/notes', 'post', 'responses', 'default')).toEqual({
            $ref: '#/components/responses/Refused',
        });
        expect(at('components', 'schemas', 'Error')).toBeDefined();
    });

    it('finds the description of the route that serves a request', () => {
        const { docs } = setup();

        expect(findRouteDoc(docs, 'GET', '/notes?tag=a')?.summary).toBe('List notes');
        expect(findRouteDoc(docs, 'get', '/notes/42')?.summary).toBe('Read a note');
        expect(findRouteDoc(docs, 'post', '/notes/42/pin')?.summary).toBe('Pin a note');
        expect(findRouteDoc(docs, 'post', '/notes/42')).toBeUndefined();
        expect(findRouteDoc(docs, 'get', '/notes/42/pin/extra')).toBeUndefined();
    });
});
