import { z } from 'zod';
import { snowflake } from '../../../Config/variables.ts';
import type { Access, Answer, RouteDoc } from './catalogue.ts';
import { ROUTES } from './catalogue.ts';

export const PROBLEM_STATUS: Readonly<Record<string, number>> = {
    VALIDATION_FAILED: 400,
    BAD_QUERY: 400,
    BAD_CURSOR: 400,
    BAD_ID: 400,
    ROLE_UNKNOWN: 400,
    ROLE_NAME_MISMATCH: 400,
    TASK_TYPE_INVALID: 400,
    CUSTOM_DURATION_REQUIRED: 400,
    UNAUTHORIZED: 401,
    LOGIN_REQUIRED: 401,
    SCOPE_MISSING: 403,
    STAFF_ONLY: 403,
    PROFILE_PRIVATE: 403,
    CSRF_FAILED: 403,
    NOT_FOUND: 404,
    MEMBER_NOT_FOUND: 404,
    TASK_NOT_FOUND: 404,
    MEMBER_DEBOARDED: 409,
    ALREADY_EXTENDED: 409,
    TASK_CHANGED: 409,
    TASK_NOT_OPEN: 409,
    TASK_PAUSED: 409,
    UNSUPPORTED_MEDIA_TYPE: 415,
    IDEMPOTENCY_KEY_REUSED: 422,
    RATE_LIMITED: 429,
    INTERNAL: 500,
    QUERY_TOO_SLOW: 503,
    DOCS_NOT_BUILT: 503,
};

const ACCESS_PROBLEMS: Readonly<Record<Access, readonly string[]>> = {
    public: [],
    roster: ['UNAUTHORIZED', 'LOGIN_REQUIRED', 'SCOPE_MISSING'],
    profile: ['UNAUTHORIZED', 'LOGIN_REQUIRED', 'PROFILE_PRIVATE', 'SCOPE_MISSING'],
    staff: ['UNAUTHORIZED', 'LOGIN_REQUIRED', 'STAFF_ONLY', 'SCOPE_MISSING'],
    key: ['UNAUTHORIZED', 'SCOPE_MISSING'],
    session: ['LOGIN_REQUIRED', 'CSRF_FAILED'],
};

const SECURITY: Readonly<Record<Access, readonly Record<string, never[]>[]>> = {
    public: [],
    roster: [{}, { apiKey: [] }, { session: [] }],
    profile: [{}, { apiKey: [] }, { session: [] }],
    staff: [{}, { apiKey: [] }, { session: [] }],
    key: [{ apiKey: [] }],
    session: [{ session: [] }],
};

type Json = Record<string, unknown>;

const SNOWFLAKE = { type: 'string', pattern: '^\\d{17,20}$', description: 'A Discord id' };

const schemaOf = (schema: z.ZodType): Json =>
    z.toJSONSchema(schema, {
        io: 'input',
        target: 'openapi-3.0',
        unrepresentable: 'any',
        override: (context) => {
            if (context.zodSchema === snowflake) Object.assign(context.jsonSchema, SNOWFLAKE);
        },
    });

const properties = (schema: z.ZodType | undefined) => {
    if (!schema) return [];
    const json = schemaOf(schema);
    const required = new Set((json['required'] as string[] | undefined) ?? []);
    return Object.entries(json['properties'] as Record<string, Json>).map(([name, property]) => ({
        name,
        property,
        required: required.has(name),
    }));
};

const parameters = (route: RouteDoc) => [
    ...properties(route.params).map(({ name, property }) => ({ name, in: 'path', required: true, schema: property })),
    ...properties(route.query).map(({ name, property, required }) => ({
        name,
        in: 'query',
        required,
        schema: property,
    })),
    ...(route.answer === 'stats' || route.path.startsWith('/analytics/')
        ? [
              {
                  name: 'filters',
                  in: 'query',
                  required: false,
                  style: 'form',
                  explode: true,
                  schema: {
                      type: 'object',
                      description: 'Any other field filters on that field, for example `status=PENDING`',
                  },
              },
          ]
        : []),
    ...(route.idempotent ? [{ $ref: '#/components/parameters/IdempotencyKey' }] : []),
];

const json = (schema: Json) => ({ 'application/json': { schema } });

const ANSWERS: Readonly<Record<Answer, Json>> = {
    data: json({ type: 'object', required: ['data'], properties: { data: {} } }),
    page: json({ $ref: '#/components/schemas/Page' }),
    stats: json({
        type: 'object',
        required: ['groupBy', 'data'],
        properties: { success: { type: 'boolean' }, groupBy: { type: 'string' }, data: { type: 'array', items: {} } },
    }),
    image: { 'image/png': { schema: { type: 'string', format: 'binary' } } },
    html: { 'text/html': { schema: { type: 'string' } } },
    site: { 'text/html': { schema: { type: 'string' } } },
    spec: json({ type: 'object' }),
};

export const problemsOf = (route: RouteDoc): readonly string[] => [
    ...new Set([
        ...(route.params || route.query || route.body ? ['VALIDATION_FAILED'] : []),
        ...ACCESS_PROBLEMS[route.access],
        ...(route.problems ?? []),
        'RATE_LIMITED',
        'INTERNAL',
    ]),
];

const responses = (route: RouteDoc) => {
    const status = route.status ?? 200;
    const answers: Record<string, Json> = { [status]: { description: 'Success', content: ANSWERS[route.answer] } };
    if (route.idempotent)
        answers['200'] = { description: 'A replay of an earlier request with the same key', content: ANSWERS.data };
    const byStatus = new Map<number, string[]>();
    for (const code of problemsOf(route)) {
        const known = PROBLEM_STATUS[code];
        if (known === undefined) throw new Error(`No status for problem ${code}`);
        byStatus.set(known, [...(byStatus.get(known) ?? []), code]);
    }
    for (const [problemStatus, codes] of [...byStatus].sort(([a], [b]) => a - b)) {
        answers[String(problemStatus)] = {
            description: codes.map((code) => `\`${code}\``).join(', '),
            content: { 'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } } },
        };
    }
    return answers;
};

const operation = (route: RouteDoc) => ({
    tags: [route.group],
    summary: route.summary,
    description: route.description,
    operationId: `${route.method}${route.path.replace(/[^a-zA-Z0-9]+(.)?/g, (_m, c: string | undefined) => (c ?? '').toUpperCase())}`,
    security: SECURITY[route.access],
    parameters: parameters(route),
    ...(route.body ? { requestBody: { required: true, content: json(schemaOf(route.body)) } } : {}),
    responses: responses(route),
});

const COMPONENTS = {
    securitySchemes: {
        apiKey: { type: 'apiKey', in: 'header', name: 'x-api-key', description: 'A key made with `npm run keys`' },
        session: {
            type: 'apiKey',
            in: 'cookie',
            name: '__Host-sekai.sid',
            description: 'A website login (`/auth/discord/login`)',
        },
    },
    parameters: {
        IdempotencyKey: {
            name: 'Idempotency-Key',
            in: 'header',
            required: false,
            description:
                'Up to 255 visible ASCII characters. A repeat with the same key and body gets the first answer.',
            schema: { type: 'string', minLength: 1, maxLength: 255 },
        },
    },
    schemas: {
        Problem: {
            type: 'object',
            required: ['type', 'title', 'status', 'code'],
            properties: {
                type: { type: 'string' },
                title: { type: 'string' },
                status: { type: 'integer' },
                code: { type: 'string' },
                detail: { type: 'string' },
                errors: {
                    type: 'array',
                    items: {
                        type: 'object',
                        required: ['path', 'message'],
                        properties: { path: { type: 'string' }, message: { type: 'string' } },
                    },
                },
            },
        },
        Page: {
            type: 'object',
            required: ['data', 'page'],
            properties: {
                data: { type: 'array', items: {} },
                page: {
                    type: 'object',
                    required: ['next', 'limit'],
                    properties: { next: { type: 'string', nullable: true }, limit: { type: 'integer' } },
                },
            },
        },
    },
};

export const GROUPS = ['Members', 'Tasks', 'Analytics', 'Me', 'Docs'] as const;

export const buildSpec = (routes: readonly RouteDoc[] = ROUTES) => {
    const paths: Record<string, Record<string, unknown>> = {};
    for (const route of routes) paths[route.path] = { ...paths[route.path], [route.method]: operation(route) };
    return {
        openapi: '3.0.3',
        info: {
            title: 'Blossoming Sekai Miku API',
            version: '1',
            description:
                'Members, tasks and analytics for the Blossoming Sekai crew. Every answer is JSON `{ data }`, a page `{ data, page }`, or a problem (`application/problem+json`). Reads are open unless the server sets `READ_ACCESS=gated`.',
        },
        servers: [{ url: '/api/v1' }],
        tags: GROUPS.map((name) => ({ name })),
        paths,
        components: COMPONENTS,
    };
};
