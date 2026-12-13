import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startDatabase } from '../support/database.js';
import { captureLogs } from '../support/logs.js';

const VA = '1449411540351713503';
const MEMBER = '100000000000000001';
const PROBLEM = 'application/problem+json; charset=utf-8';
const DAY = 24 * 60 * 60 * 1000;

let database;
let app;
let User;
let Assignment;
let rateStore;

before(async () => {
    for (const name of ['BOT_TOKEN', 'GUILD_ID']) Reflect.deleteProperty(process.env, name);
    database = await startDatabase('sekai_api_stats');
    ({ default: app } = await import('../../API/app.ts'));
    ({ default: User } = await import('../../DB/Schemas/user.ts'));
    ({ default: Assignment } = await import('../../DB/Schemas/assignment.ts'));
    ({ rateStore } = await import('../../API/stores.ts'));
});

beforeEach(() => database.reset());
after(() => database.stop());

const get = (path) => request(app).get(path);

const member = (discordId) =>
    User.create({ discordId, username: `user.${discordId.slice(-3)}`, joinedAt: new Date('2026-01-01') });

const task = (owner) =>
    Assignment.create({
        userId: owner._id,
        discordUserId: owner.discordId,
        roleCategoryId: VA,
        roleName: 'VA',
        taskType: 'skit',
        taskName: 'Skit',
        deadline: new Date(Date.now() + DAY),
        durationMs: 14 * DAY,
    });

const assertProblem = (response, status, code) => {
    assert.equal(response.status, status);
    assert.equal(response.headers['content-type'], PROBLEM);
    assert.equal(response.body.code, code);
};

describe('analytics statistics', () => {
    test('identical statistics requests that arrive together share one computation, whatever the order of the query', async (t) => {
        await task(await member(MEMBER));
        const aggregate = t.mock.method(Assignment, 'aggregate');
        const [first, again] = await Promise.all([
            get('/api/v1/analytics/stats?groupBy=status&roleName=VA').expect(200),
            get('/api/v1/analytics/stats?roleName=VA&groupBy=status').expect(200),
        ]);
        assert.deepEqual(again.body, first.body);
        assert.equal(first.body.data[0].totalTasks, 1);
        assert.equal(aggregate.mock.callCount(), 1);
        await get('/api/v1/analytics/stats?groupBy=status&roleName=VA').expect(200);
        assert.equal(aggregate.mock.callCount(), 2);
    });

    test('a statistics query that runs past its time limit is a 503 asking for narrower filters', async (t) => {
        const logs = captureLogs(t);
        const tooSlow = Object.assign(new Error('operation exceeded time limit'), { code: 50 });
        t.mock.method(Assignment, 'aggregate', () => ({
            option: () => Promise.reject(tooSlow),
        }));
        const response = await get('/api/v1/analytics/stats?groupBy=taskType');
        assertProblem(response, 503, 'QUERY_TOO_SLOW');
        assert.match(response.body.detail, /Narrow the filters/);
        assert.equal(logs.lines.filter((entry) => entry.event === 'api.failed').length, 1);
        assert.equal(response.headers['retry-after'], '60');
    });

    test('a too-slow statistics query is answered from the shared cache for a minute without running again', async (t) => {
        captureLogs(t);
        const kept = new Map();
        t.mock.method(rateStore.cache, 'get', async (key) => kept.get(key) ?? null);
        t.mock.method(rateStore.cache, 'set', async (key, value, seconds) => {
            kept.set(key, value);
            assert.equal(seconds, 60);
        });
        const tooSlow = Object.assign(new Error('operation exceeded time limit'), { code: 50 });
        const aggregate = t.mock.method(Assignment, 'aggregate', () => ({ option: () => Promise.reject(tooSlow) }));
        for (const _attempt of [1, 2]) {
            const response = await get('/api/v1/analytics/stats?groupBy=roleName');
            assertProblem(response, 503, 'QUERY_TOO_SLOW');
            assert.equal(response.headers['retry-after'], '60');
        }
        assert.equal(aggregate.mock.callCount(), 1);
        assert.equal([...kept.keys()].filter((key) => key.endsWith(':failed')).length, 1);
    });
});
