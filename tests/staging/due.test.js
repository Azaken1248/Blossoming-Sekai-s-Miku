import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { MongoClient, ObjectId } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { stagingDatabase } from '../../Staging/database.ts';
import { deadlineFor, describeTask, moveDeadline, pendingTasks } from '../../Staging/due.ts';
import { REMINDER_THRESHOLDS } from '../../Config/roleTable.ts';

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

test('the staging commands accept only sekai_staging on this machine', () => {
    assert.equal(stagingDatabase('mongodb://127.0.0.1:27017/sekai_staging?replicaSet=rs0'), 'sekai_staging');
    for (const name of ['sekai', 'sekai_rehearsal', 'sekai_staging2', '']) {
        assert.throws(
            () => stagingDatabase(`mongodb://127.0.0.1/${name}`),
            new RegExp(`refusing database "${name}": it must be sekai_staging`),
        );
    }
    assert.throws(() => stagingDatabase('mongodb://db.example/sekai_staging'), /refusing host db.example: the staging/);
    assert.throws(() => stagingDatabase('mongodb+srv://127.0.0.1/sekai_staging'), /refusing mongodb\+srv:/);
    assert.throws(() => stagingDatabase(''), /not a single-host/);
});

describe('the moment a deadline is moved to', () => {
    test('sits between the two reminders, inside the final one, or just past the deadline', () => {
        const short = task();
        assert.deepEqual(deadlineFor(short, 'first', NOW, REMINDER_THRESHOLDS), new Date(NOW.getTime() + 36 * HOUR));
        assert.deepEqual(deadlineFor(short, 'final', NOW, REMINDER_THRESHOLDS), new Date(NOW.getTime() + 18 * HOUR));
        assert.deepEqual(deadlineFor(short, 'overdue', NOW, REMINDER_THRESHOLDS), new Date(NOW.getTime() - 60_000));
        assert.deepEqual(
            deadlineFor(task({ durationMs: 14 * DAY }), 'first', NOW, REMINDER_THRESHOLDS),
            new Date(NOW.getTime() + 3 * DAY),
        );
        assert.deepEqual(
            deadlineFor(task({ durationMs: 28 * DAY }), 'first', NOW, REMINDER_THRESHOLDS),
            new Date(NOW.getTime() + 4 * DAY),
        );
    });

    test('describes a task by id, role, type, name and deadline', () => {
        const one = task();
        assert.equal(describeTask(one), `${String(one._id)}  VA skit  Opening skit  due 2026-12-21 12:00 UTC`);
        assert.equal(describeTask(task({ _id: 'x', taskName: '', deadline: null })), 'x  VA skit  (no name)  paused');
    });
});

describe('moving a deadline', () => {
    let server;
    let client;
    let tasks;

    before(async () => {
        server = await MongoMemoryServer.create();
        client = await MongoClient.connect(server.getUri('sekai_staging'));
        tasks = client.db('sekai_staging').collection('assignments');
    });
    after(async () => {
        await client.close();
        await server.stop();
    });
    beforeEach(() => tasks.deleteMany({}));

    test('moves a pending task and lets both reminders fire again', async () => {
        const one = task();
        await tasks.insertOne(one);
        const moved = await moveDeadline(tasks, String(one._id), 'final', REMINDER_THRESHOLDS, NOW);
        assert.deepEqual(moved.deadline, new Date(NOW.getTime() + 18 * HOUR));
        const stored = await tasks.findOne({ _id: one._id });
        assert.deepEqual(
            [stored.deadline, stored.firstReminderSent, stored.finalReminderSent],
            [moved.deadline, false, false],
        );
    });

    test('past the deadline, says whether the final reminder went out', async () => {
        const one = task();
        await tasks.insertOne(one);
        for (const [moment, reminded] of [
            ['missed', false],
            ['overdue', true],
        ]) {
            assert.ok((await moveDeadline(tasks, String(one._id), moment, REMINDER_THRESHOLDS)).deadline < new Date());
            const stored = await tasks.findOne({ _id: one._id });
            assert.deepEqual([stored.firstReminderSent, stored.finalReminderSent], [reminded, reminded]);
        }
    });

    test('refuses an unknown moment or id, and a missing, finished or paused task', async () => {
        const done = task({ status: 'COMPLETED' });
        const paused = task({ deadline: null, pausedAt: NOW });
        await tasks.insertMany([done, paused]);
        await assert.rejects(
            moveDeadline(tasks, String(done._id), 'soon', REMINDER_THRESHOLDS),
            /one of first, final, overdue, missed/,
        );
        await assert.rejects(moveDeadline(tasks, 'nope', 'final', REMINDER_THRESHOLDS), /"nope" is not a task id/);
        await assert.rejects(moveDeadline(tasks, String(new ObjectId()), 'final', REMINDER_THRESHOLDS), /no task/);
        await assert.rejects(
            moveDeadline(tasks, String(done._id), 'final', REMINDER_THRESHOLDS),
            /is COMPLETED, not pending/,
        );
        await assert.rejects(
            moveDeadline(tasks, String(paused._id), 'final', REMINDER_THRESHOLDS),
            /paused for a hiatus/,
        );
    });

    test("lists a member's pending tasks, oldest first", async () => {
        const older = task({ assignedAt: new Date(NOW.getTime() - 3 * DAY), taskName: 'older' });
        await tasks.insertMany([
            task({ taskName: 'newer' }),
            older,
            task({ status: 'LATE' }),
            task({ discordUserId: '2'.repeat(18) }),
        ]);
        assert.deepEqual(
            (await pendingTasks(tasks, MEMBER)).map(({ taskName }) => taskName),
            ['older', 'newer'],
        );
    });
});
