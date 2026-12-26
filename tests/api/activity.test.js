import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startDatabase } from '../support/database.js';
import { issueKey } from '../support/keys.js';

const VA = '1449411540351713503';
const MEMBER = '100000000000000001';
const OTHER = '100000000000000002';
const MISSING = '100000000000000099';
const DAY = 24 * 60 * 60 * 1000;
const DISCORD_VARIABLES = ['BOT_TOKEN', 'GUILD_ID'];

let database;
let app;
let User;
let Assignment;
let AuditEvent;
let HiatusRequest;
let TaskRequest;
let reader;

before(async () => {
    for (const name of DISCORD_VARIABLES) Reflect.deleteProperty(process.env, name);
    database = await startDatabase('sekai_api_activity');
    ({ default: app } = await import('../../API/app.ts'));
    ({ default: User } = await import('../../DB/Schemas/user.ts'));
    ({ default: Assignment } = await import('../../DB/Schemas/assignment.ts'));
    ({ default: AuditEvent } = await import('../../DB/Schemas/auditEvent.ts'));
    ({ default: HiatusRequest } = await import('../../DB/Schemas/hiatusRequest.ts'));
    ({ default: TaskRequest } = await import('../../DB/Schemas/taskRequest.ts'));
});

beforeEach(async () => {
    await database.reset();
    await User.create({ discordId: MEMBER, username: 'va.one' });
    await User.create({ discordId: OTHER, username: 'editor.one' });
    reader = await issueKey(['read'], 'reader');
});

after(() => database.stop());

const get = (path) => request(app).get(path);
const staffGet = (path) => get(path).set('x-api-key', reader.token);
const ago = (ms) => new Date(Date.now() - ms);

const task = async (fields = {}) => {
    const owner = await User.findOne({ discordId: fields.discordUserId ?? MEMBER });
    return Assignment.create({
        userId: owner._id,
        discordUserId: owner.discordId,
        roleCategoryId: VA,
        roleName: 'VA',
        taskType: 'skit',
        assignedAt: ago(5 * DAY),
        deadline: new Date(Date.now() + DAY),
        durationMs: 6 * DAY,
        ...fields,
    });
};

describe('a member stats', () => {
    test('count their tasks, on time and late, and their months and roles', async () => {
        await task({ status: 'COMPLETED', completedAt: ago(DAY), deadline: new Date() });
        await task({ status: 'COMPLETED', completedAt: new Date(), deadline: ago(DAY), roleName: 'Editor' });
        await task({ status: 'LATE', deadline: ago(DAY), extensionCount: 1 });
        await Assignment.collection.insertOne(
            {
                userId: (await User.findOne({ discordId: MEMBER }))._id,
                discordUserId: MEMBER,
                roleCategoryId: VA,
                taskType: 'skit',
                deadline: new Date(),
            },
            { bypassDocumentValidation: true },
        );
        await task({ discordUserId: OTHER, status: 'COMPLETED', completedAt: new Date() });
        const { data } = (await get(`/api/v1/users/${MEMBER}/stats`).expect(200)).body;
        assert.deepEqual(
            [data.total, data.open, data.overdue, data.completed, data.completedOnTime, data.completedLate],
            [4, 1, 1, 2, 1, 1],
        );
        assert.deepEqual([data.onTimeRate, data.extensionsUsed, data.monthly.length], [50, 1, 12]);
        assert.deepEqual(data.byRole, [
            { roleName: 'Editor', completed: 1 },
            { roleName: 'VA', completed: 1 },
        ]);
    });

    test('are a 404 for someone with no record, and a 400 for an id that is not one', async () => {
        assert.equal((await get(`/api/v1/users/${MISSING}/stats`)).body.code, 'NOT_FOUND');
        assert.equal((await get('/api/v1/users/abc/stats')).body.code, 'VALIDATION_FAILED');
    });
});

describe('a member tasks', () => {
    test('page newest first, filter by status, and carry what the profile shows', async () => {
        const newest = await task({ taskName: 'Newest', assignedAt: ago(DAY) });
        await task({ taskName: 'Middle', assignedAt: ago(2 * DAY), status: 'COMPLETED', completedAt: ago(DAY) });
        await task({ taskName: 'Oldest', assignedAt: ago(3 * DAY) });
        await task({ discordUserId: OTHER, taskName: 'Not theirs' });
        const first = (await get(`/api/v1/users/${MEMBER}/tasks?limit=2`).expect(200)).body;
        assert.deepEqual(
            first.data.map(({ taskName }) => taskName),
            ['Newest', 'Middle'],
        );
        assert.deepEqual(Object.keys(first.data[0]).sort(), [
            '_id',
            'assignedAt',
            'completedAt',
            'deadline',
            'extensionCount',
            'hasExtended',
            'roleName',
            'status',
            'taskName',
            'taskType',
        ]);
        assert.equal(first.data[0]._id, newest._id.toString());
        const second = (await get(`/api/v1/users/${MEMBER}/tasks?limit=2&cursor=${first.page.next}`).expect(200)).body;
        assert.deepEqual([second.data.map(({ taskName }) => taskName), second.page.next], [['Oldest'], null]);
        const done = (await get(`/api/v1/users/${MEMBER}/tasks?status=COMPLETED`).expect(200)).body.data;
        assert.deepEqual(
            done.map(({ taskName }) => taskName),
            ['Middle'],
        );
        assert.equal((await get(`/api/v1/users/${MEMBER}/tasks?status=DONE`)).body.code, 'VALIDATION_FAILED');
        assert.equal((await get(`/api/v1/users/${MISSING}/tasks`)).body.code, 'NOT_FOUND');
    });
});

describe('a member requests', () => {
    test('list submissions, extensions and hiatus newest first, each open or closed', async () => {
        const open = await task({ taskName: 'Open skit' });
        const finished = await task({ taskName: 'Done skit', status: 'COMPLETED', completedAt: new Date() });
        const base = { discordId: MEMBER, requestedBy: MEMBER, channelId: null, reason: null };
        await TaskRequest.create({
            ...base,
            kind: 'submission',
            taskId: open._id.toString(),
            requestedAt: ago(DAY),
            status: 'pending',
        });
        await TaskRequest.create({
            ...base,
            kind: 'extension',
            taskId: finished._id.toString(),
            reason: 'busy',
            requestedAt: ago(2 * DAY),
            status: 'pending',
        });
        await TaskRequest.create({
            ...base,
            kind: 'submission',
            taskId: finished._id.toString(),
            requestedAt: ago(3 * DAY),
            status: 'approved',
            decidedBy: OTHER,
            decidedAt: ago(2 * DAY),
        });
        await HiatusRequest.create({
            discordId: MEMBER,
            reason: 'Exams',
            channelId: null,
            requestedAt: ago(DAY / 2),
            status: 'pending',
        });
        await HiatusRequest.create({
            discordId: MEMBER,
            reason: 'Trip',
            channelId: null,
            requestedAt: ago(20 * DAY),
            status: 'pending',
        });
        await HiatusRequest.create({
            discordId: MEMBER,
            reason: 'Move',
            channelId: null,
            requestedAt: ago(30 * DAY),
            status: 'denied',
            decidedBy: OTHER,
            decidedAt: ago(29 * DAY),
        });
        await HiatusRequest.create({
            discordId: OTHER,
            reason: 'Not theirs',
            channelId: null,
            requestedAt: new Date(),
            status: 'pending',
        });
        const { data } = (await staffGet(`/api/v1/users/${MEMBER}/requests`).expect(200)).body;
        assert.deepEqual(
            data.map(({ kind, state, reason, task: shown }) => [kind, state, reason, shown?.taskName ?? null]),
            [
                ['hiatus', 'open', 'Exams', null],
                ['submission', 'open', null, 'Open skit'],
                ['extension', 'closed', 'busy', 'Done skit'],
                ['submission', 'approved', null, 'Done skit'],
                ['hiatus', 'expired', 'Trip', null],
                ['hiatus', 'denied', 'Move', null],
            ],
        );
        assert.ok(!JSON.stringify(data).includes(OTHER), 'who decided is not shown');
        assert.equal((await get(`/api/v1/users/${MISSING}/requests`)).body.code, 'NOT_FOUND');
    });
});

describe('a member history', () => {
    test('pages the audit rows about them, by type, latest first, without who made each change', async () => {
        const row = (action, at, extra = {}) =>
            AuditEvent.create({
                at,
                action,
                actor: { kind: 'member', id: OTHER },
                via: 'slash',
                target: { discordId: MEMBER, ...extra.target },
                context: {},
                ...(extra.reason ? { reason: extra.reason } : {}),
                ...(extra.change ? { change: extra.change } : {}),
            });
        await row('strike.added', ago(3 * DAY), { reason: 'Missed deadline', change: { strikes: { from: 0, to: 1 } } });
        await row('hiatus.started', ago(2 * DAY), { reason: 'Exams' });
        await row('task.completed', ago(DAY), { target: { taskId: 't1', taskTitle: 'Skit' } });
        await row('admin.override', ago(DAY / 2));
        await AuditEvent.create({
            at: new Date(),
            action: 'strike.added',
            actor: { kind: 'system', name: 'scheduler' },
            via: 'scheduler',
            target: { discordId: OTHER },
            context: {},
        });
        const all = (await get(`/api/v1/users/${MEMBER}/history?limit=2`).expect(200)).body;
        assert.deepEqual(
            all.data.map(({ action }) => action),
            ['task.completed', 'hiatus.started'],
        );
        assert.deepEqual(all.data[0], {
            _id: all.data[0]._id,
            at: all.data[0].at,
            action: 'task.completed',
            reason: null,
            change: null,
            taskId: 't1',
            taskTitle: 'Skit',
        });
        const rest = (await staffGet(`/api/v1/users/${MEMBER}/history?limit=2&cursor=${all.page.next}`).expect(200))
            .body;
        assert.deepEqual(
            rest.data.map(({ action, reason }) => [action, reason]),
            [['strike.added', 'Missed deadline']],
        );
        assert.deepEqual(rest.data[0].change, { strikes: { from: 0, to: 1 } });
        const strikes = (await get(`/api/v1/users/${MEMBER}/history?type=strikes`).expect(200)).body.data;
        assert.deepEqual(
            strikes.map(({ action }) => action),
            ['strike.added'],
        );
        assert.ok(!JSON.stringify(all).includes(OTHER));
        assert.equal((await get(`/api/v1/users/${MEMBER}/history?type=secrets`)).body.code, 'VALIDATION_FAILED');
        assert.equal((await get(`/api/v1/users/${MISSING}/history`)).body.code, 'NOT_FOUND');
    });
});
