import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { MongoClient, ObjectId } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { deadlineFor, describeTask, moveDeadline, pendingTasks, rehearsalDatabase } from '../../tools/rehearsal/due.js';

const run = promisify(execFile);
const CLI = fileURLToPath(new URL('../../tools/rehearsal-due.js', import.meta.url));
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = new Date('2026-12-15T12:00:00.000Z');
const MEMBER = '100000000000000001';

const task = (fields = {}) => ({
    _id: new ObjectId(),
    discordUserId: MEMBER,
    roleName: 'VA',
    taskType: 'skit',
    taskName: 'Opening skit',
    status: 'PENDING',
    assignedAt: new Date(NOW.getTime() - DAY),
    deadline: new Date(NOW.getTime() + 6 * DAY),
    durationMs: 7 * DAY,
    firstReminderSent: true,
    finalReminderSent: true,
    ...fields,
});

describe('the rehearsal database guard', () => {
    test('accepts only sekai_rehearsal or a sekai_test database on this machine', () => {
        assert.equal(rehearsalDatabase('mongodb://127.0.0.1:27017/sekai_rehearsal?replicaSet=rs0'), 'sekai_rehearsal');
        assert.equal(rehearsalDatabase('mongodb://localhost/sekai_test_bot'), 'sekai_test_bot');
        assert.throws(
            () => rehearsalDatabase('mongodb://127.0.0.1/sekai'),
            /refusing database "sekai": it must be sekai_rehearsal or start with sekai_test/,
        );
        assert.throws(
            () => rehearsalDatabase('mongodb://127.0.0.1/sekai_rehearsal2'),
            /refusing database "sekai_rehearsal2"/,
        );
        assert.throws(
            () => rehearsalDatabase('mongodb://db.example/sekai_rehearsal'),
            /refusing host db.example: the rehearsal tools only write/,
        );
        assert.throws(() => rehearsalDatabase('mongodb+srv://127.0.0.1/sekai_rehearsal'), /refusing mongodb\+srv:/);
        assert.throws(() => rehearsalDatabase(''), /not a single-host/);
    });
});

describe('the moment a deadline is moved to', () => {
    test('sits between the two reminders, inside the final one, or just past the deadline', () => {
        const short = task();
        assert.deepEqual(deadlineFor(short, 'first', NOW), new Date(NOW.getTime() + 36 * HOUR));
        assert.deepEqual(deadlineFor(short, 'final', NOW), new Date(NOW.getTime() + 12 * HOUR));
        assert.deepEqual(deadlineFor(short, 'overdue', NOW), new Date(NOW.getTime() - 60_000));
        const medium = task({ durationMs: 14 * DAY });
        assert.deepEqual(deadlineFor(medium, 'first', NOW), new Date(NOW.getTime() + 3 * DAY));
        const long = task({ durationMs: 28 * DAY });
        assert.deepEqual(deadlineFor(long, 'first', NOW), new Date(NOW.getTime() + 4 * DAY));
    });

    test('describes a task by id, role, type, name and deadline', () => {
        const one = task();
        assert.equal(describeTask(one), `${String(one._id)}  VA skit  Opening skit  due 2026-12-21 12:00`);
        assert.equal(
            describeTask(task({ _id: 'x', taskName: '', deadline: null })),
            'x  VA skit  (no name)  due paused',
        );
    });
});

describe('moving a deadline in a rehearsal database', () => {
    let server;
    let client;
    let tasks;
    let uri;

    before(async () => {
        server = await MongoMemoryServer.create();
        uri = server.getUri('sekai_rehearsal');
        client = await MongoClient.connect(uri);
        tasks = client.db('sekai_rehearsal').collection('assignments');
    });
    after(async () => {
        await client.close();
        await server.stop();
    });
    beforeEach(() => tasks.deleteMany({}));

    test('moves a pending task and lets both reminders fire again', async () => {
        const one = task();
        await tasks.insertOne(one);
        const moved = await moveDeadline(tasks, one._id, 'final', NOW);
        assert.deepEqual(moved.deadline, new Date(NOW.getTime() + 12 * HOUR));
        const stored = await tasks.findOne({ _id: one._id });
        assert.deepEqual(
            [stored.deadline, stored.firstReminderSent, stored.finalReminderSent],
            [moved.deadline, false, false],
        );
        const later = await moveDeadline(tasks, one._id, 'overdue');
        assert.ok(later.deadline < new Date());
    });

    test('refuses an unknown moment, a missing, finished or paused task', async () => {
        const done = task({ status: 'COMPLETED' });
        const paused = task({ deadline: null, pausedAt: NOW });
        await tasks.insertMany([done, paused]);
        await assert.rejects(moveDeadline(tasks, done._id, 'soon'), /--at must be one of first, final, overdue/);
        await assert.rejects(moveDeadline(tasks, new ObjectId(), 'final'), /no task/);
        await assert.rejects(moveDeadline(tasks, done._id, 'final'), /is COMPLETED, not pending/);
        await assert.rejects(moveDeadline(tasks, paused._id, 'final'), /paused for a hiatus/);
    });

    test("lists a member's pending tasks, oldest first", async () => {
        const older = task({ assignedAt: new Date(NOW.getTime() - 3 * DAY), taskName: 'older' });
        const newer = task({ taskName: 'newer' });
        await tasks.insertMany([newer, older, task({ status: 'LATE' }), task({ discordUserId: '2'.repeat(18) })]);
        assert.deepEqual(
            (await pendingTasks(tasks, MEMBER)).map(({ taskName }) => taskName),
            ['older', 'newer'],
        );
    });

    test('npm run rehearsal:due lists and moves, and refuses anything else', async () => {
        const one = task();
        await tasks.insertOne(one);
        const node = (args) => run(process.execPath, [CLI, '--uri', uri, ...args]);
        assert.match((await node(['--member', MEMBER])).stdout, /Opening skit {2}due 2026-12-21 12:00/);
        assert.equal((await node(['--member', '3'.repeat(18)])).stdout, 'No pending tasks.\n');
        const moved = await node(['--task', String(one._id), '--at', 'first']);
        assert.match(
            moved.stdout,
            /^Moved to the first moment: .*\nRestart the test bot: its scheduler runs once at start\.\n$/,
        );
        await assert.rejects(node(['--task', String(one._id)]), /usage: npm run rehearsal:due/);
        const withoutUri = { ...process.env };
        delete withoutUri.MONGO_URI;
        await assert.rejects(run(process.execPath, [CLI], { env: withoutUri }), /usage: npm run rehearsal:due/);
        const fromEnv = await run(process.execPath, [CLI, '--member', MEMBER], {
            env: { ...process.env, MONGO_URI: uri },
        });
        assert.match(fromEnv.stdout, /Opening skit/);
        await assert.rejects(node(['--task', 'nope', '--at', 'final']), /"nope" is not a task id/);
        await assert.rejects(
            run(process.execPath, [CLI, '--uri', uri.replace('sekai_rehearsal', 'sekai'), '--member', MEMBER]),
            /refusing database "sekai"/,
        );
    });
});
