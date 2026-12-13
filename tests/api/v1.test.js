import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import sharp from 'sharp';
import { startDatabase } from '../support/database.js';
import { captureLogs } from '../support/logs.js';
import { issueKey } from '../support/keys.js';

let KEY;
const VA = '1449411540351713503';
const MEMBER = '100000000000000001';
const OTHER = '100000000000000002';
const MISSING = '100000000000000099';
const PROBLEM = 'application/problem+json; charset=utf-8';
const DISCORD_VARIABLES = ['BOT_TOKEN', 'GUILD_ID'];
const DAY = 24 * 60 * 60 * 1000;

let database;
let app;
let User;
let Assignment;

before(async () => {
    for (const name of DISCORD_VARIABLES) Reflect.deleteProperty(process.env, name);
    database = await startDatabase('sekai_api_v1');
    ({ default: app } = await import('../../API/app.ts'));
    ({ default: User } = await import('../../DB/Schemas/user.ts'));
    ({ default: Assignment } = await import('../../DB/Schemas/assignment.ts'));
});

beforeEach(async () => {
    await database.reset();
    KEY = (await issueKey()).token;
});
after(() => database.stop());

const get = (path) => request(app).get(path);
const post = (path, body = {}) => request(app).post(path).set('x-api-key', KEY).send(body);

const member = (discordId, fields = {}) =>
    User.create({ discordId, username: `user.${discordId.slice(-3)}`, joinedAt: new Date('2026-01-01'), ...fields });

const task = async (owner, fields = {}) => {
    const created = await Assignment.create({
        userId: owner._id,
        discordUserId: owner.discordId,
        roleCategoryId: VA,
        roleName: 'VA',
        taskType: 'skit',
        taskName: 'Skit',
        deadline: new Date(Date.now() + DAY),
        durationMs: 14 * DAY,
        ...fields,
    });
    return created;
};

const assertProblem = (response, status, code) => {
    assert.equal(response.status, status);
    assert.equal(response.headers['content-type'], PROBLEM);
    assert.equal(response.body.status, status);
    assert.equal(response.body.code, code);
    assert.equal(response.body.type, `https://sekaiapi.azaken.com/problems/${code.toLowerCase().replaceAll('_', '-')}`);
    assert.equal(typeof response.body.title, 'string');
    assert.equal(response.body.requestId, response.headers['x-request-id']);
};

const walk = async (path) => {
    const pages = [];
    let next = null;
    do {
        const separator = path.includes('?') ? '&' : '?';
        const response = await get(next ? `${path}${separator}cursor=${next}` : path).expect(200);
        pages.push(response.body.data);
        next = response.body.page.next;
    } while (next !== null);
    return pages;
};

describe('members', () => {
    test('pages the member list newest first, through ties, with every member exactly once', async () => {
        for (const [index, id] of ['5', '4', '3', '2', '1'].entries()) {
            await member(`10000000000000000${id}`, { joinedAt: new Date(Date.UTC(2026, 0, 1 + (index % 2))) });
        }
        const first = await get('/api/v1/users?limit=2').expect(200);
        assert.deepEqual(Object.keys(first.body), ['data', 'page']);
        assert.equal(first.body.page.limit, 2);
        const pages = await walk('/api/v1/users?limit=2');
        assert.deepEqual(
            pages.map((page) => page.length),
            [2, 2, 1],
        );
        const ids = pages.flat().map(({ discordId }) => discordId);
        assert.equal(new Set(ids).size, 5);
        assert.deepEqual(pages.flat()[0].storedRoles, []);
    });

    test('searches by name or id', async () => {
        await member(MEMBER, { username: 'miku.fan' });
        await member(OTHER, { username: 'rin' });
        const { body } = await get('/api/v1/users?search=MIKU').expect(200);
        assert.deepEqual(
            body.data.map(({ discordId }) => discordId),
            [MEMBER],
        );
        assert.equal(body.page.next, null);
        assert.equal(body.page.limit, 50);
    });

    test('explains every invalid query at once', async () => {
        const response = await get(`/api/v1/users?limit=0&search=${'x'.repeat(101)}`);
        assertProblem(response, 400, 'VALIDATION_FAILED');
        assert.deepEqual(
            response.body.errors.map(({ path }) => path),
            ['query.limit', 'query.search'],
        );
    });

    test('refuses a cursor it did not issue, or one for another list', async () => {
        assertProblem(await get('/api/v1/users?cursor=bogus'), 400, 'BAD_CURSOR');
        await member(MEMBER);
        await member(OTHER);
        const { body } = await get('/api/v1/analytics/assignments?limit=1&sort=status').expect(200);
        assert.equal(body.page.next, null);
        await task(await User.findOne({ discordId: MEMBER }));
        await task(await User.findOne({ discordId: OTHER }));
        const tasks = await get('/api/v1/analytics/assignments?limit=1&sort=status').expect(200);
        const response = await get(`/api/v1/users?cursor=${tasks.body.page.next}`);
        assertProblem(response, 400, 'BAD_CURSOR');
        assert.equal(response.body.detail, 'cursor was issued for a different sort');
    });

    test('reads one member, their summary, or 404 as a problem', async () => {
        await member(MEMBER);
        assert.equal((await get(`/api/v1/users/${MEMBER}`).expect(200)).body.data.discordId, MEMBER);
        assert.equal((await get(`/api/v1/users/${MEMBER}/summary`).expect(200)).body.data.discordId, MEMBER);
        const missing = await get(`/api/v1/users/${MISSING}`);
        assertProblem(missing, 404, 'NOT_FOUND');
        assert.equal(missing.body.title, 'Member not found');
        assertProblem(await get(`/api/v1/users/${MISSING}/summary`), 404, 'NOT_FOUND');
        const bad = await get('/api/v1/users/abc');
        assertProblem(bad, 400, 'VALIDATION_FAILED');
        assert.deepEqual(bad.body.errors, [
            { path: 'params.discordId', message: 'must be a Discord id (17 to 20 digits)' },
        ]);
    });

    test('creates a member and changes strikes, with the key', async () => {
        const created = await post('/api/v1/users', { discordId: MEMBER, username: '  miku  ' }).expect(201);
        assert.equal(created.body.data.username, 'miku');
        assert.deepEqual((await post(`/api/v1/users/${MEMBER}/strikes/add`).expect(200)).body, {
            data: { strikes: 1 },
        });
        assert.deepEqual((await post(`/api/v1/users/${MEMBER}/strikes/remove`).expect(200)).body, {
            data: { strikes: 0 },
        });
        assertProblem(await post(`/api/v1/users/${MISSING}/strikes/add`), 404, 'NOT_FOUND');
        assertProblem(await post(`/api/v1/users/${MISSING}/strikes/remove`), 404, 'NOT_FOUND');
        const invalid = await post('/api/v1/users', { discordId: '1', username: '' });
        assertProblem(invalid, 400, 'VALIDATION_FAILED');
        assert.deepEqual(
            invalid.body.errors.map(({ path }) => path),
            ['body.discordId', 'body.username'],
        );
    });
});

describe('tasks', () => {
    test('assigns with the role rules, and answers each refusal as a problem', async () => {
        await member(MEMBER);
        const created = await post('/api/v1/assignments', {
            discordId: MEMBER,
            roleCategoryId: VA,
            taskType: 'skit',
        }).expect(201);
        assert.deepEqual([created.body.data.roleName, created.body.data.taskName], ['VA', '']);
        const named = await post('/api/v1/assignments', {
            discordId: MEMBER,
            roleCategoryId: VA,
            taskType: 'skit',
            roleName: 'va',
        }).expect(201);
        assert.equal(named.body.data.roleName, 'VA');
        const custom = await post('/api/v1/assignments', {
            discordId: MEMBER,
            roleCategoryId: VA,
            taskType: 'custom',
            deadlineHours: '12',
        }).expect(201);
        assert.ok(new Date(custom.body.data.deadline) > new Date());

        const refusals = [
            [{ discordId: MISSING, roleCategoryId: VA, taskType: 'skit' }, 404, 'MEMBER_NOT_FOUND'],
            [{ discordId: MEMBER, roleCategoryId: '100000000000000777', taskType: 'skit' }, 400, 'ROLE_UNKNOWN'],
            [{ discordId: MEMBER, roleCategoryId: VA, taskType: 'mv' }, 400, 'TASK_TYPE_INVALID'],
            [{ discordId: MEMBER, roleCategoryId: VA, taskType: 'skit', roleName: 'SVA' }, 400, 'ROLE_NAME_MISMATCH'],
            [{ discordId: MEMBER, roleCategoryId: VA, taskType: 'custom' }, 400, 'CUSTOM_DURATION_REQUIRED'],
            [{ discordId: MEMBER, roleCategoryId: VA, taskType: 'skit', deadlineHours: 0 }, 400, 'VALIDATION_FAILED'],
        ];
        for (const [body, status, code] of refusals)
            assertProblem(await post('/api/v1/assignments', body), status, code);
        const invalid = await post('/api/v1/assignments', { discordId: MEMBER, roleCategoryId: VA, taskType: 'mv' });
        assert.match(invalid.body.detail, /^"mv" is not a VA task\. Use one of: skit, story, joke_cover/);

        await User.updateOne({ discordId: MEMBER }, { isDeboarded: true });
        assertProblem(
            await post('/api/v1/assignments', { discordId: MEMBER, roleCategoryId: VA, taskType: 'skit' }),
            409,
            'MEMBER_DEBOARDED',
        );
    });

    test('completes and extends a task, refusing what cannot be done', async () => {
        const owner = await member(MEMBER);
        const open = await task(owner);
        const id = String(open._id);
        assert.equal((await post(`/api/v1/assignments/${id}/complete`).expect(200)).body.data.status, 'COMPLETED');
        assertProblem(await post(`/api/v1/assignments/${id}/complete`), 409, 'TASK_NOT_OPEN');
        assertProblem(await post('/api/v1/assignments/nope/complete'), 400, 'VALIDATION_FAILED');

        const other = String((await task(owner))._id);
        assertProblem(
            await post(`/api/v1/assignments/${other}/extend`, { extensionHours: -1 }),
            400,
            'VALIDATION_FAILED',
        );
        assert.equal(
            (await post(`/api/v1/assignments/${other}/extend`, { extensionHours: 24 }).expect(200)).body.data
                .extensionCount,
            1,
        );
        await post(`/api/v1/assignments/${other}/extend`, { extensionHours: 24 }).expect(200);
        assertProblem(
            await post(`/api/v1/assignments/${other}/extend`, { extensionHours: 24 }),
            409,
            'ALREADY_EXTENDED',
        );
        assertProblem(
            await post('/api/v1/assignments/0123456789abcdef01234567/extend', { extensionHours: 1 }),
            404,
            'TASK_NOT_FOUND',
        );
    });

    test('pages overdue tasks by deadline, and finds a member’s next pending task', async () => {
        const owner = await member(MEMBER);
        for (const days of [3, 1, 2])
            await task(owner, { taskName: `late ${days}`, deadline: new Date(Date.now() - days * DAY) });
        await task(owner, { taskName: 'future' });
        const pages = await walk('/api/v1/assignments/overdue?limit=2');
        assert.deepEqual(
            pages.flat().map(({ taskName }) => taskName),
            ['late 3', 'late 2', 'late 1'],
        );
        assert.equal((await get(`/api/v1/assignments/pending/${MEMBER}`).expect(200)).body.data.taskName, 'late 3');
        assertProblem(await get(`/api/v1/assignments/pending/${MISSING}`), 404, 'NOT_FOUND');
    });
});

describe('analytics', () => {
    test('pages assignments in any allowed sort, nulls included, keeping the old success field', async () => {
        const owner = await member(MEMBER);
        for (const [index, completedAt] of [
            null,
            new Date('2026-02-01'),
            null,
            new Date('2026-01-01'),
            null,
        ].entries()) {
            await task(owner, {
                taskName: `t${String(index)}`,
                completedAt,
                status: completedAt ? 'COMPLETED' : 'PENDING',
            });
        }
        for (const sort of ['-completedAt', 'completedAt', 'status,-completedAt']) {
            const first = await get(`/api/v1/analytics/assignments?sort=${sort}&limit=2`).expect(200);
            assert.equal(first.body.success, true);
            assert.equal(first.body.data[0].userId.discordId, MEMBER);
            const names = (await walk(`/api/v1/analytics/assignments?sort=${sort}&limit=2`))
                .flat()
                .map(({ taskName }) => taskName);
            assert.equal(new Set(names).size, 5, sort);
        }
        const filtered = await get('/api/v1/analytics/assignments?status=COMPLETED').expect(200);
        assert.deepEqual([filtered.body.data.length, filtered.body.page.limit], [2, 100]);
        assertProblem(await get('/api/v1/analytics/assignments?sort=userId'), 400, 'BAD_QUERY');
        assertProblem(await get('/api/v1/analytics/assignments?limit=201'), 400, 'VALIDATION_FAILED');
    });

    test('pages members, 200 at a time by default, and groups statistics', async () => {
        await member(MEMBER);
        await member(OTHER, { joinedAt: new Date('2026-02-01') });
        const { body } = await get('/api/v1/analytics/users').expect(200);
        assert.deepEqual(
            [body.success, body.page.limit, body.data.map(({ discordId }) => discordId)],
            [true, 200, [OTHER, MEMBER]],
        );
        assert.equal((await walk('/api/v1/analytics/users?limit=1')).length, 2);
        await task(await User.findOne({ discordId: MEMBER }));
        const stats = await get('/api/v1/analytics/stats?groupBy=roleName').expect(200);
        assert.deepEqual([stats.body.success, stats.body.groupBy, stats.body.data[0]._id], [true, 'roleName', 'VA']);
        assertProblem(await get('/api/v1/analytics/stats?groupBy=$where'), 400, 'BAD_QUERY');
    });
});

describe('errors', () => {
    test('an unknown route, malformed JSON and an oversized body are problems too', async () => {
        assertProblem(await get('/api/v1/nothing'), 404, 'NOT_FOUND');
        const malformed = await request(app)
            .post('/api/v1/users')
            .set('x-api-key', KEY)
            .set('content-type', 'application/json')
            .send('{"discordId":');
        assertProblem(malformed, 400, 'MALFORMED_BODY');
        const huge = await request(app)
            .post('/api/v1/users')
            .set('x-api-key', KEY)
            .set('content-type', 'application/json')
            .send(JSON.stringify({ padding: 'x'.repeat(11 * 1024 * 1024) }));
        assertProblem(huge, 413, 'BODY_TOO_LARGE');
    });

    test('an unexpected failure is a 500 with no detail, logged and tied to the request', async (t) => {
        const logs = captureLogs(t);
        t.mock.method(User, 'findOne', () => {
            throw new Error('mongodb://internal-host refused');
        });
        const response = await get(`/api/v1/users/${MEMBER}`).set('cf-ray', '8f3c2a1b4d5e6f70-SIN');
        assertProblem(response, 500, 'INTERNAL');
        assert.equal(response.body.requestId, '8f3c2a1b4d5e6f70-SIN');
        assert.ok(!JSON.stringify(response.body).includes('internal-host'));
        const [line] = logs.lines.filter((entry) => entry.event === 'api.failed');
        assert.deepEqual(
            [line.route, line.requestId, line.err.message],
            [`/api/v1/users/${MEMBER}`, '8f3c2a1b4d5e6f70-SIN', 'mongodb://internal-host refused'],
        );
    });

    test('writes need a key with the write scope, and say so as a problem', async (t) => {
        captureLogs(t);
        assertProblem(await request(app).post('/api/v1/users').send({}), 401, 'UNAUTHORIZED');
        assertProblem(await request(app).post('/api/v1/users').set('x-api-key', 'wrong').send({}), 401, 'UNAUTHORIZED');
        const reader = await issueKey(['read'], 'reader');
        const refused = await request(app).post('/api/v1/users').set('x-api-key', reader.token).send({});
        assertProblem(refused, 403, 'SCOPE_MISSING');
        assert.equal(refused.body.title, 'This key does not have the write scope');
    });
});

describe('old paths', () => {
    test('still answer as before, with Deprecation, Sunset and a link to their successor', async (t) => {
        const logs = captureLogs(t);
        await member(MEMBER);
        const listed = await get('/api/users?limit=5').expect(200);
        assert.deepEqual([listed.body.success, listed.body.count], [true, 1]);
        assert.equal(listed.headers.deprecation, '@1795996800');
        assert.equal(listed.headers.sunset, 'Wed, 30 Dec 2026 00:00:00 GMT');
        assert.equal(listed.headers.link, '</api/v1/users>; rel="successor-version"');
        const share = await get(`/api/users/share/${MEMBER}`).expect(200);
        assert.equal(share.headers.link, `</api/v1/users/${MEMBER}/share>; rel="successor-version"`);
        const overdue = await get('/api/assignments/overdue').expect(200);
        assert.equal(overdue.headers.link, '</api/v1/assignments/overdue>; rel="successor-version"');
        assert.deepEqual(
            logs.lines.filter((line) => line.event === 'http.deprecated').map(({ successor }) => successor),
            ['/api/v1/users', `/api/v1/users/${MEMBER}/share`, '/api/v1/assignments/overdue'],
        );
        const v1 = await get('/api/v1/users').expect(200);
        assert.equal(v1.headers.deprecation, undefined);
    });
});

describe('cards', () => {
    test('a missing member gets 404 with the placeholder picture, without going to the network', async (t) => {
        const fetch = t.mock.method(globalThis, 'fetch', async () => {
            throw new Error('offline');
        });
        const missing = await get(`/api/v1/users/${MISSING}/card.png`).buffer(true);
        assert.deepEqual(
            [missing.status, missing.headers['cache-control'], missing.headers['content-type']],
            [404, 'no-store', 'image/png'],
        );
        const { format, width, height } = await sharp(missing.body).metadata();
        assert.deepEqual([format, Math.max(width, height)], ['png', 870]);
        assert.ok(missing.body.length < 1024 * 1024, `the placeholder is ${String(missing.body.length)} bytes`);
        assert.equal(fetch.mock.callCount(), 0);
    });
});

describe('requests without a body', () => {
    test('are checked as an empty body', async () => {
        const response = await request(app).post('/api/v1/users').set('x-api-key', KEY);
        assertProblem(response, 400, 'VALIDATION_FAILED');
        assert.deepEqual(
            response.body.errors.map(({ path }) => path),
            ['body.discordId', 'body.username'],
        );
    });
});
