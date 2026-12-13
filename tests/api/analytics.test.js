import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { captureLogs } from '../support/logs.js';
import request from 'supertest';
import { startDatabase } from '../support/database.js';

const BASE = '/api/v1/analytics';
const INTERNAL = 'connect ECONNREFUSED mongodb://internal-host';

let database;
let app;
let Assignment;
let User;

before(async () => {
    database = await startDatabase('sekai_api_analytics');
    ({ default: app } = await import('../../API/app.ts'));
    ({ default: Assignment } = await import('../../DB/Schemas/assignment.ts'));
    ({ default: User } = await import('../../DB/Schemas/user.ts'));
});

beforeEach(() => database.reset());
after(() => database.stop());

const get = (path, query = {}) => request(app).get(`${BASE}${path}`).query(query);

const insertMembers = (count) =>
    database
        .db()
        .collection('users')
        .insertMany(
            Array.from({ length: count }, (_, index) => ({
                discordId: `10000000000000${String(index).padStart(4, '0')}`,
                username: `member.${index}`,
                joinedAt: new Date(Date.UTC(2026, 0, 1) + index * 1000),
            })),
            { bypassDocumentValidation: true },
        );

test('lists assignments with their member and the paging used', async () => {
    const user = await User.create({ discordId: '100000000000000001', username: 'member.one' });
    await Assignment.create({
        userId: user._id,
        discordUserId: user.discordId,
        roleCategoryId: '1',
        roleName: 'VA',
        taskType: 'skit',
        deadline: new Date('2026-07-01'),
        durationMs: 14 * 24 * 60 * 60 * 1000,
    });
    const { body } = await get('/assignments', { status: 'PENDING' }).expect(200);
    assert.deepEqual([body.success, body.data.length, body.page], [true, 1, { next: null, limit: 100 }]);
    assert.equal(body.data[0].userId.username, 'member.one');
});

test('lists members newest first with a total, without their assignments', async () => {
    await insertMembers(3);
    const { body } = await get('/users').expect(200);
    assert.deepEqual([body.data.length, body.page], [3, { next: null, limit: 200 }]);
    assert.deepEqual(
        body.data.map((user) => user.username),
        ['member.2', 'member.1', 'member.0'],
    );
    assert.equal('assignments' in body.data[0], false);
});

test('pages members with a cursor and refuses a limit out of range', async () => {
    await insertMembers(3);
    const first = await get('/users', { limit: '2' }).expect(200);
    assert.deepEqual(
        first.body.data.map((user) => user.username),
        ['member.2', 'member.1'],
    );
    const second = await get('/users', { limit: '2', cursor: first.body.page.next }).expect(200);
    assert.deepEqual(
        second.body.data.map((user) => user.username),
        ['member.0'],
    );
    assert.equal(second.body.page.next, null);
    for (const limit of ['9999', '-1', 'x']) {
        const { body } = await get('/users', { limit }).expect(400);
        assert.equal(body.code, 'VALIDATION_FAILED');
    }
});

test('counts assignments by status unless told otherwise, honouring filters', async () => {
    await database
        .db()
        .collection('assignments')
        .insertMany(
            [
                { status: 'LATE', roleName: 'VA', firstReminderSent: true, extensionCount: 2 },
                { status: 'LATE', roleName: 'VA', firstReminderSent: false, extensionCount: 0 },
                { status: 'PENDING', roleName: 'Editor', firstReminderSent: false, extensionCount: 0 },
            ],
            { bypassDocumentValidation: true },
        );
    const { body } = await get('/stats').expect(200);
    assert.deepEqual(body, {
        success: true,
        groupBy: 'status',
        data: [
            { _id: 'LATE', totalTasks: 2, avgExtensions: 1, extendedTasks: 1, firstRemindersSent: 1 },
            { _id: 'PENDING', totalTasks: 1, avgExtensions: 0, extendedTasks: 0, firstRemindersSent: 0 },
        ],
    });
    const grouped = await get('/stats', { groupBy: 'roleName', status: 'PENDING' }).expect(200);
    assert.deepEqual(
        grouped.body.data.map(({ _id, totalTasks }) => [_id, totalTasks]),
        [['Editor', 1]],
    );
    const extended = await get('/stats', { groupBy: 'hasExtended' }).expect(200);
    assert.deepEqual(
        extended.body.data.map(({ _id, totalTasks }) => [_id, totalTasks]),
        [
            [false, 2],
            [true, 1],
        ],
    );
});

test('refuses grouping by a field that is not allowed', async () => {
    const { body } = await get('/stats', { groupBy: '$where' }).expect(400);
    assert.equal(
        body.detail,
        'groupBy must be one of: status, roleName, roleCategoryId, taskType, discordUserId, hasExtended',
    );
});

test('explains a malformed filter with 400', async () => {
    const { body } = await get('/stats', { status: 'DONE' }).expect(400);
    assert.equal(body.detail, 'status must be one of: PENDING, COMPLETED, LATE, EXCUSED');
});

for (const [path, model, method] of [
    ['/assignments', () => Assignment, 'find'],
    ['/users', () => User, 'find'],
    ['/stats', () => Assignment, 'aggregate'],
]) {
    test(`${path} hides and logs an unexpected failure`, async (t) => {
        const logs = captureLogs(t);
        t.mock.method(model(), method, () => {
            throw new Error(INTERNAL);
        });
        const { body } = await get(path).expect(500);
        assert.deepEqual([body.code, body.status, body.detail], ['INTERNAL', 500, undefined]);
        assert.ok(!JSON.stringify(body).includes('internal-host'));
        assert.deepEqual(
            logs.lines
                .filter((line) => line.level === 'error')
                .map(({ event, route, err }) => [event, route, err.message]),
            [['api.failed', `${BASE}${path}`, INTERNAL]],
        );
    });
}
