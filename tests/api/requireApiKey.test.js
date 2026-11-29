import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startDatabase } from '../support/database.js';
import { reportApiKeyStatus, requireApiKey } from '../../API/middleware/requireApiKey.ts';
import { requireKey } from '../../API/v1/auth.ts';
import { captureLogs } from '../support/logs.js';

const KEY = 'a'.repeat(64);
const MEMBER = '100000000000000001';
const TASK = '0123456789abcdef01234567';
const OLD_WRITE_ROUTES = [
    ['post', '/api/users'],
    ['post', `/api/users/${MEMBER}/strikes/add`],
    ['post', `/api/users/${MEMBER}/strikes/remove`],
    ['post', '/api/assignments'],
    ['post', `/api/assignments/${TASK}/complete`],
    ['post', `/api/assignments/${TASK}/extend`],
];
const V1_WRITE_ROUTES = OLD_WRITE_ROUTES.map(([method, path]) => [method, path.replace('/api/', '/api/v1/')]);
const WRITE_ROUTES = [...OLD_WRITE_ROUTES, ...V1_WRITE_ROUTES];

let database;
let app;
let savedKey;
let logs;

before(async () => {
    savedKey = process.env.API_KEY;
    database = await startDatabase('sekai_api_auth');
    ({ default: app } = await import('../../API/app.ts'));
});

beforeEach(async (t) => {
    process.env.API_KEY = KEY;
    logs = captureLogs();
    t.after(logs.restore);
    await database.reset();
});

after(async () => {
    process.env.API_KEY = savedKey;
    await database.stop();
});

const routerLayers = (stack) =>
    stack.flatMap((layer) => (layer.route ? [layer] : layer.handle?.stack ? routerLayers(layer.handle.stack) : []));

describe('write routes', () => {
    test('every route that is not a GET runs requireApiKey before its handler', () => {
        const unguarded = routerLayers(app.router.stack)
            .filter(({ route }) => Object.keys(route.methods).some((method) => method !== 'get'))
            .filter(({ route }) => ![requireApiKey, requireKey].includes(route.stack[0]?.handle))
            .map(({ route }) => `${Object.keys(route.methods).join(',')} ${route.path}`);
        assert.deepEqual(unguarded, []);
    });

    test('the list below names every guarded route the app mounts', () => {
        const guarded = routerLayers(app.router.stack).filter(({ route }) =>
            [requireApiKey, requireKey].includes(route.stack[0]?.handle),
        ).length;
        assert.equal(guarded, WRITE_ROUTES.length);
    });

    for (const [method, path] of WRITE_ROUTES) {
        test(`${method.toUpperCase()} ${path} is refused without a key`, async () => {
            const response = await request(app)[method](path).send({});
            const expected = path.startsWith('/api/v1/') ? 'UNAUTHORIZED' : undefined;
            assert.deepEqual(
                [response.status, response.body.code, expected ? undefined : response.body.error],
                [401, expected, expected ? undefined : 'Unauthorized'],
            );
        });

        test(`${method.toUpperCase()} ${path} is refused with a wrong key of the same length`, async () => {
            const response = await request(app)[method](path).set('x-api-key', 'b'.repeat(64)).send({});
            assert.equal(response.status, 401);
        });

        test(`${method.toUpperCase()} ${path} is refused with a key of another length`, async () => {
            const response = await request(app)[method](path).set('x-api-key', KEY.slice(1)).send({});
            assert.equal(response.status, 401);
        });

        test(`${method.toUpperCase()} ${path} passes the guard with the right key`, async () => {
            const response = await request(app)[method](path).set('x-api-key', KEY).send({});
            assert.ok(![401, 503].includes(response.status), `got ${response.status}`);
        });

        test(`${method.toUpperCase()} ${path} is disabled with 503 when no key is configured`, async () => {
            delete process.env.API_KEY;
            const response = await request(app)[method](path).set('x-api-key', '').send({});
            assert.equal(response.status, 503);
            if (path.startsWith('/api/v1/')) assert.equal(response.body.code, 'WRITES_DISABLED');
            else
                assert.deepEqual(response.body, {
                    error: 'Write operations are disabled: the server has no API_KEY configured.',
                });
        });
    }

    test('reads stay open when no key is configured', async () => {
        delete process.env.API_KEY;
        await request(app).get('/api/users').expect(200);
    });
});

describe('requireApiKey', () => {
    const call = (headers, ip, url = '/x') => {
        const outcome = {};
        const res = {
            status(code) {
                outcome.status = code;
                return this;
            },
            json(body) {
                outcome.body = body;
                return this;
            },
        };
        const req = { method: 'POST', originalUrl: url, ip, get: (name) => headers[name] };
        requireApiKey(req, res, () => {
            outcome.next = true;
        });
        return outcome;
    };

    test('calls next only for the configured key', () => {
        assert.deepEqual(call({ 'x-api-key': KEY }), { next: true });
        assert.deepEqual(call({ 'x-api-key': 'nope' }, '203.0.113.9'), {
            status: 401,
            body: { error: 'Unauthorized' },
        });
    });

    test('logs who was refused, and "unknown" when the address is missing', () => {
        call({}, '203.0.113.9');
        call({});
        call({ 'x-api-key': 'nope' }, '203.0.113.9', '/x?search=private');
        assert.deepEqual(
            logs.lines.map(({ level, event, reason, method, path, ip }) => ({
                level,
                event,
                reason,
                method,
                path,
                ip,
            })),
            [
                {
                    level: 'warn',
                    event: 'auth.rejected',
                    reason: 'no_key',
                    method: 'POST',
                    path: '/x',
                    ip: '203.0.113.9',
                },
                { level: 'warn', event: 'auth.rejected', reason: 'no_key', method: 'POST', path: '/x', ip: 'unknown' },
                {
                    level: 'warn',
                    event: 'auth.rejected',
                    reason: 'wrong_key',
                    method: 'POST',
                    path: '/x',
                    ip: '203.0.113.9',
                },
            ],
        );
    });

    test('keeps each refusal on one log line', () => {
        call(
            {},
            '203.0.113.9' + String.fromCharCode(10) + 'fake',
            '/x' + String.fromCharCode(13, 10) + '[AUTH] forged',
        );
        const { path, ip } = logs.lines.at(-1);
        assert.deepEqual({ path, ip }, { path: '/x[AUTH] forged', ip: '203.0.113.9fake' });
    });
});

describe('reportApiKeyStatus', () => {
    test('warns how to create a key when none is set', (t) => {
        delete process.env.API_KEY;
        reportApiKeyStatus();
        const [line] = logs.lines;
        assert.equal(line.event, 'auth.key_missing');
        assert.equal(line.level, 'warn');
        assert.match(line.msg, /API_KEY is not set: reads work, every write returns 503/);
        assert.match(line.msg, /openssl rand -hex 32/);
        assert.equal(logs.lines.length, 1);
        t.mock.reset();
    });

    test('warns about a key shorter than 32 characters', () => {
        process.env.API_KEY = 'short';
        reportApiKeyStatus();
        const { level, event, minimum } = logs.lines.at(-1);
        assert.deepEqual({ level, event, minimum }, { level: 'warn', event: 'auth.key_short', minimum: 32 });
    });

    test('confirms a key of 32 characters or more', () => {
        process.env.API_KEY = 'c'.repeat(32);
        reportApiKeyStatus();
        assert.deepEqual(
            logs.lines.map(({ level, event }) => [level, event]),
            [['info', 'auth.key_configured']],
        );
    });
});
