import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startDatabase } from '../support/database.js';
import { issueKey } from '../support/keys.js';

let KEY;
const VA = '1449411540351713503';
const MEMBER = '100000000000000001';
const PROBLEM = 'application/problem+json; charset=utf-8';
const DISCORD_VARIABLES = ['BOT_TOKEN', 'GUILD_ID'];

let database;
let app;
let User;
let Assignment;
let AuditEvent;

before(async () => {
    for (const name of DISCORD_VARIABLES) Reflect.deleteProperty(process.env, name);
    database = await startDatabase('sekai_api_idempotency');
    ({ default: app } = await import('../../API/app.ts'));
    ({ default: User } = await import('../../DB/Schemas/user.ts'));
    ({ default: Assignment } = await import('../../DB/Schemas/assignment.ts'));
    ({ default: AuditEvent } = await import('../../DB/Schemas/auditEvent.ts'));
});

beforeEach(async () => {
    await database.reset();
    KEY = (await issueKey()).token;
});
after(() => database.stop());

const post = (path, body = {}) => request(app).post(path).set('x-api-key', KEY).send(body);

const member = (discordId) => User.create({ discordId, username: `user.${discordId.slice(-3)}` });

const assertProblem = (response, status, code) => {
    assert.equal(response.status, status);
    assert.equal(response.headers['content-type'], PROBLEM);
    assert.equal(response.body.code, code);
};

describe('Idempotency-Key on POST /api/v1/assignments', () => {
    test('an Idempotency-Key makes a repeated create return the first task', async () => {
        await member(MEMBER);
        const body = { discordId: MEMBER, roleCategoryId: VA, taskType: 'skit', taskName: 'Once' };
        const keyed = (key, sent = body) => post('/api/v1/assignments', sent).set('Idempotency-Key', key);
        const first = await keyed('order-1').expect(201);
        assert.equal(first.headers['idempotent-replayed'], undefined);
        assert.equal(first.body.data.sourceId, undefined);
        assert.equal(first.body.data.sourceHash, undefined);
        assert.ok(first.body.data.createdAt);
        const again = await keyed('order-1', {
            taskName: 'Once',
            taskType: 'skit',
            roleCategoryId: VA,
            discordId: MEMBER,
        }).expect(200);
        assert.equal(again.headers['idempotent-replayed'], 'true');
        assert.equal(again.body.data._id, first.body.data._id);
        assertProblem(await keyed('order-1', { ...body, taskName: 'Twice' }), 422, 'IDEMPOTENCY_KEY_REUSED');
        await keyed('order-2').expect(201);
        assertProblem(await keyed('has space'), 400, 'VALIDATION_FAILED');
        assertProblem(await keyed('x'.repeat(256)), 400, 'VALIDATION_FAILED');
        assert.equal(await Assignment.countDocuments({ taskName: 'Once' }), 2);
        const racing = await Promise.all([keyed('order-3'), keyed('order-3'), keyed('order-3')]);
        assert.deepEqual(racing.map(({ status }) => status).sort(), [200, 200, 201]);
        assert.equal(new Set(racing.map(({ body: { data } }) => data._id)).size, 1);
    });

    test('without a key every request makes a task', async () => {
        await member(MEMBER);
        const body = { discordId: MEMBER, roleCategoryId: VA, taskType: 'skit' };
        await post('/api/v1/assignments', body).expect(201);
        await post('/api/v1/assignments', body).expect(201);
        assert.equal(await Assignment.countDocuments(), 2);
    });

    test('a replay writes no second audit event, and the header is allowed and exposed across origins', async () => {
        await member(MEMBER);
        const body = { discordId: MEMBER, roleCategoryId: VA, taskType: 'skit' };
        await post('/api/v1/assignments', body).set('Idempotency-Key', 'audit-1').expect(201);
        await post('/api/v1/assignments', body).set('Idempotency-Key', 'audit-1').expect(200);
        assert.equal(await AuditEvent.countDocuments({ action: 'task.assigned' }), 1);
        const preflight = await request(app)
            .options('/api/v1/assignments')
            .set('origin', 'https://sekai.azaken.com')
            .set('access-control-request-method', 'POST')
            .set('access-control-request-headers', 'content-type,idempotency-key');
        assert.match(preflight.headers['access-control-allow-headers'], /Idempotency-Key/);
        const exposed = await post('/api/v1/assignments', body)
            .set('origin', 'https://sekai.azaken.com')
            .set('Idempotency-Key', 'audit-1');
        assert.equal(exposed.headers['access-control-expose-headers'], 'Idempotent-Replayed');
    });
});
