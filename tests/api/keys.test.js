import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startDatabase } from '../support/database.js';
import { issueKey } from '../support/keys.js';
import { captureLogs } from '../support/logs.js';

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
let requireWrite;
let sessionWrite;
let apiKeys;
let AuditEvent;
let writer;
let logs;

before(async () => {
    database = await startDatabase('sekai_api_keys');
    ({ default: app } = await import('../../API/app.ts'));
    ({ requireWrite, sessionWrite } = await import('../../API/access/index.ts'));
    ({ apiKeys } = await import('../../Utils/DBUtils/index.ts'));
    ({ default: AuditEvent } = await import('../../DB/Schemas/auditEvent.ts'));
});

beforeEach(async (t) => {
    logs = captureLogs(t);
    await database.reset();
    writer = await issueKey(['read', 'write'], 'website');
});

after(() => database.stop());

const routerLayers = (stack) =>
    stack.flatMap((layer) => (layer.route ? [layer] : layer.handle?.stack ? routerLayers(layer.handle.stack) : []));

const isOld = (path) => !path.startsWith('/api/v1/');

describe('write routes', () => {
    test('every route that is not a GET is guarded by a key or a session check before its handler', () => {
        const changing = routerLayers(app.router.stack).filter(({ route }) =>
            Object.keys(route.methods).some((method) => method !== 'get'),
        );
        const unguarded = changing
            .filter(({ route }) => ![requireWrite, sessionWrite].includes(route.stack[0]?.handle))
            .map(({ route }) => `${Object.keys(route.methods).join(',')} ${route.path}`);
        assert.deepEqual(unguarded, []);
        const keyed = changing.filter(({ route }) => route.stack[0]?.handle === requireWrite);
        assert.equal(keyed.length, WRITE_ROUTES.length);
    });

    for (const [method, path] of WRITE_ROUTES) {
        const name = `${method.toUpperCase()} ${path}`;

        test(`${name} is refused without a key`, async () => {
            const response = await request(app)[method](path).send({});
            assert.equal(response.status, 401);
            if (isOld(path)) assert.deepEqual(response.body, { error: 'Unauthorized' });
            else assert.equal(response.body.code, 'UNAUTHORIZED');
        });

        test(`${name} is refused with a key that is not valid`, async () => {
            const forged = `${writer.token.slice(0, -1)}${writer.token.endsWith('A') ? 'B' : 'A'}`;
            for (const token of ['wrong', forged, `miku_${'0'.repeat(24)}_${'a'.repeat(43)}`]) {
                const response = await request(app)[method](path).set('x-api-key', token).send({});
                assert.equal(response.status, 401, token);
            }
        });

        test(`${name} is refused with a key that only reads`, async () => {
            const reader = await issueKey(['read'], 'reader');
            const response = await request(app)[method](path).set('x-api-key', reader.token).send({});
            assert.equal(response.status, 403);
            if (isOld(path)) assert.deepEqual(response.body, { error: 'Forbidden' });
            else assert.equal(response.body.code, 'SCOPE_MISSING');
        });

        test(`${name} passes the guard with a write key`, async () => {
            const response = await request(app)[method](path).set('x-api-key', writer.token).send({});
            assert.ok(![401, 403].includes(response.status), `got ${String(response.status)}`);
        });
    }
});

describe('keys', () => {
    test('the API reports at startup how many keys are active, and warns when none are', async () => {
        const { reportAccess } = await import('../../API/access/report.ts');
        await reportAccess();
        await apiKeys.revoke(writer.id);
        await reportAccess();
        const lines = logs.lines.filter((line) => line.event === 'auth.status');
        assert.deepEqual(
            lines.map(({ level, activeKeys, readAccess, login }) => [level, activeKeys, readAccess, login]),
            [
                ['info', 1, 'public', false],
                ['warn', 0, 'public', false],
            ],
        );
        assert.equal(
            lines[1].msg,
            'No active API keys: every write returns 401. Create one with npm run keys -- create',
        );
    });

    test('the key service makes a usable key, recorded as made from the command line', async () => {
        const { apiKeyService } = await import('../../Services/index.ts');
        const { withContext } = await import('../../Runtime/context.ts');
        const { key, token } = await withContext({ cli: 'keys' }, () => apiKeyService.create('cron', 'read'));
        assert.match(token, new RegExp(`^miku_${key.id}_[A-Za-z0-9_-]{43}$`));
        assert.deepEqual(await apiKeyService.verify(token), { id: key.id, name: 'cron', scopes: ['read'] });
        const [event] = await AuditEvent.find({ action: 'apikey.created' }).lean();
        assert.deepEqual(
            [event.actor, event.via, event.target],
            [{ kind: 'system', name: 'cli' }, 'cli', { keyId: key.id, keyName: 'cron' }],
        );
    });

    test('login answers that it is not set up when its settings are missing', async () => {
        const response = await request(app).get('/auth/me');
        assert.deepEqual(
            [response.status, response.body.code, response.headers['cache-control']],
            [503, 'LOGIN_DISABLED', 'no-store'],
        );
    });

    test('a revoked key is refused, and the refusal is logged on one line without the key', async () => {
        await apiKeys.revoke(writer.id);
        const response = await request(app)
            .post('/api/v1/users?x=1')
            .set('x-api-key', writer.token)
            .send({ discordId: MEMBER, username: 'va' });
        assert.equal(response.status, 401);
        assert.equal(response.body.title, 'API key not valid');
        const [line] = logs.lines.filter((entry) => entry.event === 'auth.rejected');
        assert.deepEqual([line.reason, line.method, line.path], ['bad_key', 'POST', '/api/v1/users']);
        assert.ok(!JSON.stringify(logs.lines).includes(writer.token));
    });

    test('a bad key is refused on reads too, so a caller learns its key is wrong', async () => {
        const response = await request(app).get('/api/v1/users').set('x-api-key', 'wrong');
        assert.equal(response.status, 401);
        const old = await request(app).get('/api/users').set('x-api-key', 'wrong');
        assert.deepEqual([old.status, old.body], [401, { error: 'Unauthorized' }]);
    });

    test('a write is audited under the key that made it, and the key is marked as used', async () => {
        await request(app)
            .post('/api/v1/users')
            .set('x-api-key', writer.token)
            .send({ discordId: MEMBER, username: 'va' })
            .expect(201);
        const [event] = await AuditEvent.find().lean();
        assert.deepEqual(
            [event.action, event.actor, event.via],
            ['member.onboarded', { kind: 'api', id: writer.id, name: 'website' }, 'api'],
        );
        const [stored] = await apiKeys.list();
        assert.ok(stored.lastUsedAt instanceof Date);
    });
});
