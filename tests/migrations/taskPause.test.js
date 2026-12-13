import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose, { Types } from 'mongoose';
import { startDatabase } from '../support/database.js';

const DAY = 86_400_000;
const WEEK = 7 * DAY;
const FAR = new Date('2099-12-31');

let database;
let baseline;
let step;
let lengthOf;
let MigrationCheckError;

before(async () => {
    database = await startDatabase('sekai_task_pause');
    ({ default: baseline } = await import('../../DB/Migrations/0001-baseline.ts'));
    ({ default: step, lengthOf } = await import('../../DB/Migrations/0011-task-pause-and-length.ts'));
    ({ MigrationCheckError } = await import('../../DB/Migrations/checks.ts'));
});

after(async () => {
    await database.stop();
});

let fresh = 0;
const emptyDatabase = async () => {
    fresh += 1;
    const db = mongoose.connection.client.db(`task_pause_${String(fresh)}`);
    await baseline.up({ db });
    return { db };
};

const rejectsCheck = (promise) =>
    assert.rejects(promise, (error) => {
        assert.ok(error instanceof MigrationCheckError);
        return true;
    });

const at = (days) => new Date(Date.UTC(2026, 9, 1) + days * DAY);

const row = (fields) => ({ _id: new Types.ObjectId(), taskType: 'custom', ...fields });

describe('0011 lengthOf', () => {
    test('a role-table task type takes the table length', () => {
        assert.equal(lengthOf(row({ roleName: 'SVA', taskType: 'full_cover', deadline: FAR })), 4 * WEEK);
        assert.equal(lengthOf(row({ roleName: 'BOT DEV', taskType: 'bug_fix' }), at(30)), 3 * DAY);
    });

    test('a custom task takes the deadline it was assigned with', () => {
        assert.equal(lengthOf(row({ roleName: 'artist', assignedAt: at(0), deadline: FAR }), at(10)), 10 * DAY);
    });

    test('an assigned deadline not after the assignment is ignored', () => {
        const task = row({ roleName: 'artist', assignedAt: at(0), deadline: at(5) });
        assert.equal(lengthOf(task, at(0)), 5 * DAY);
        assert.equal(lengthOf(row({ roleName: 'artist', deadline: at(5) }), at(9)), WEEK);
    });

    test('without an audit record, the deadline less its extensions is used', () => {
        const base = { assignedAt: at(0), deadline: at(40), extensionCount: 2 };
        assert.equal(lengthOf(row({ ...base, roleName: 'artist', customExtension: 3 * DAY })), 34 * DAY);
        assert.equal(lengthOf(row({ ...base, roleName: 'artist' })), 12 * DAY);
        assert.equal(lengthOf(row({ ...base, roleName: 'editor' })), 40 * DAY);
        assert.equal(lengthOf(row({ ...base, roleName: null })), 40 * DAY);
        assert.equal(lengthOf(row({ roleName: 'artist', assignedAt: at(0), deadline: at(3) })), 3 * DAY);
    });

    test('a paused, unrecorded or negative length falls back to one week', () => {
        assert.equal(lengthOf(row({ roleName: 'artist', assignedAt: at(0), deadline: FAR })), WEEK);
        assert.equal(lengthOf(row({ roleName: 'artist', deadline: at(3) })), WEEK);
        assert.equal(lengthOf(row({ roleName: 'artist', assignedAt: at(0) })), WEEK);
        const extended = { assignedAt: at(0), deadline: at(10), extensionCount: 1 };
        assert.equal(lengthOf(row({ ...extended, roleName: 'artist' })), WEEK);
        assert.equal(
            lengthOf(row({ roleName: 'mixer', taskType: 'unknown', assignedAt: at(0), deadline: at(9) })),
            9 * DAY,
        );
    });
});

const seed = async ({ db }) => {
    await db.collection('users').insertMany([
        { discordId: 'away', isOnHiatus: true },
        { discordId: 'unrecorded', isOnHiatus: true },
        { discordId: 'back', isOnHiatus: false },
    ]);
    const ids = {
        paused: new Types.ObjectId(),
        duringHiatus: new Types.ObjectId(),
        unrecorded: new Types.ObjectId(),
        stuck: new Types.ObjectId(),
        normal: new Types.ObjectId(),
        done: new Types.ObjectId(),
        known: new Types.ObjectId(),
        bare: new Types.ObjectId(),
        loose: new Types.ObjectId(),
    };
    const pending = { status: 'PENDING', firstReminderSent: true, finalReminderSent: true };
    await db.collection('assignments').insertMany([
        { _id: ids.paused, discordUserId: 'away', roleName: 'SVA', taskType: 'full_cover', deadline: FAR, ...pending },
        {
            _id: ids.duringHiatus,
            discordUserId: 'away',
            roleName: 'mixer',
            taskType: 'short_cover',
            deadline: at(20),
            assignedAt: at(0),
            ...pending,
        },
        {
            _id: ids.unrecorded,
            discordUserId: 'unrecorded',
            roleName: 'artist',
            taskType: 'custom',
            deadline: FAR,
            assignedAt: at(0),
            ...pending,
        },
        {
            _id: ids.stuck,
            discordUserId: 'back',
            roleName: 'artist',
            taskType: 'custom',
            deadline: FAR,
            assignedAt: at(0),
            ...pending,
        },
        {
            _id: ids.normal,
            discordUserId: 'back',
            roleName: 'VA',
            taskType: 'skit',
            deadline: at(14),
            assignedAt: at(0),
            status: 'PENDING',
        },
        { _id: ids.done, discordUserId: 'away', roleName: 'VA', taskType: 'story', deadline: FAR, status: 'COMPLETED' },
        {
            _id: ids.known,
            discordUserId: 'back',
            roleName: 'VA',
            taskType: 'skit',
            deadline: at(30),
            durationMs: 5,
            status: 'COMPLETED',
        },
        {
            _id: ids.bare,
            discordUserId: 'back',
            roleName: 'artist',
            taskType: 'custom',
            deadline: at(9),
            assignedAt: at(0),
            status: 'PENDING',
        },
        {
            _id: ids.loose,
            discordUserId: 'back',
            roleName: 'artist',
            taskType: 'custom',
            deadline: at(4),
            assignedAt: at(0),
            status: 'PENDING',
        },
    ]);
    await db.collection('auditevents').insertMany([
        { action: 'hiatus.started', target: { discordId: 'away' }, at: at(1) },
        { action: 'hiatus.started', target: { discordId: 'away' }, at: at(8) },
        { action: 'hiatus.started', target: { discordId: 'unrecorded' }, at: 'not a date' },
        {
            action: 'task.assigned',
            target: { taskId: ids.stuck.toString() },
            at: at(0),
            change: { deadline: { to: at(12) } },
        },
        {
            action: 'task.assigned',
            target: { taskId: ids.stuck.toString() },
            at: at(2),
            change: { deadline: { to: at(50) } },
        },
        {
            action: 'task.assigned',
            target: { taskId: ids.unrecorded.toString() },
            at: at(0),
            change: { deadline: { to: 'soon' } },
        },
        { action: 'task.assigned', target: { taskId: ids.bare.toString() }, at: at(0) },
    ]);
    return ids;
};

describe('0011-task-pause-and-length', () => {
    test('stores lengths, pauses tasks of members away, restarts stuck ones, and down restores 2099', async () => {
        const context = await emptyDatabase();
        const ids = await seed(context);
        const tasks = context.db.collection('assignments');
        await rejectsCheck(step.verify(context, 'up'));
        const before = Date.now();
        await step.up(context);
        const after = Date.now();
        await step.verify(context, 'up');
        const read = (id) => tasks.findOne({ _id: id });

        const paused = await read(ids.paused);
        assert.equal(paused.deadline, null);
        assert.deepEqual(paused.pausedAt, at(8));
        assert.equal(paused.durationMs, 4 * WEEK);
        assert.equal(paused.finalReminderSent, true);
        const duringHiatus = await read(ids.duringHiatus);
        assert.equal(duringHiatus.deadline, null);
        assert.deepEqual(duringHiatus.pausedAt, at(8));
        assert.equal(duringHiatus.durationMs, 3 * WEEK);
        const unrecorded = await read(ids.unrecorded);
        assert.equal(unrecorded.durationMs, WEEK);
        assert.ok(unrecorded.pausedAt.getTime() >= before && unrecorded.pausedAt.getTime() <= after);
        const stuck = await read(ids.stuck);
        assert.equal(stuck.durationMs, 12 * DAY);
        assert.equal(stuck.pausedAt, null);
        assert.equal(stuck.firstReminderSent, false);
        assert.equal(stuck.finalReminderSent, false);
        const restarted = stuck.deadline.getTime() - 12 * DAY;
        assert.ok(restarted >= before && restarted <= after);
        const normal = await read(ids.normal);
        assert.deepEqual(normal.deadline, at(14));
        assert.equal(normal.durationMs, 2 * WEEK);
        assert.equal(normal.pausedAt, undefined);
        assert.deepEqual((await read(ids.done)).deadline, FAR);
        assert.equal((await read(ids.known)).durationMs, 5);
        assert.equal((await read(ids.bare)).durationMs, 9 * DAY);
        assert.equal((await read(ids.loose)).durationMs, 4 * DAY);

        await rejectsCheck(step.verify(context, 'down'));
        await step.down(context);
        await step.verify(context, 'down');
        const restored = await read(ids.paused);
        assert.deepEqual(restored.deadline, FAR);
        assert.equal(restored.firstReminderSent, true);
        assert.equal(restored.finalReminderSent, true);
        assert.equal(restored.pausedAt, undefined);
        assert.equal(restored.durationMs, undefined);
        assert.equal(await tasks.countDocuments({ durationMs: { $exists: true } }), 0);

        await step.up(context);
        await step.verify(context, 'up');
        assert.deepEqual((await read(ids.paused)).pausedAt, at(8));
    });

    test('verify names each kind of leftover', async () => {
        const context = await emptyDatabase();
        const tasks = context.db.collection('assignments');
        await context.db.collection('users').insertOne({ discordId: 'away', isOnHiatus: true });
        await step.verify(context, 'up');
        await step.verify(context, 'down');
        const leftovers = [
            [{ status: 'COMPLETED', deadline: at(1) }, 'up'],
            [{ status: 'PENDING', deadline: FAR, durationMs: 1 }, 'up'],
            [{ status: 'PENDING', deadline: null, durationMs: 1 }, 'up'],
            [{ status: 'PENDING', discordUserId: 'away', deadline: at(1), durationMs: 1 }, 'up'],
            [{ status: 'PENDING', deadline: null }, 'down'],
            [{ status: 'PENDING', deadline: at(1), pausedAt: null }, 'down'],
            [{ status: 'PENDING', deadline: at(1), durationMs: 1 }, 'down'],
        ];
        for (const [fields, direction] of leftovers) {
            const { insertedId } = await tasks.insertOne({ discordUserId: 'back', ...fields });
            await rejectsCheck(step.verify(context, direction));
            await tasks.deleteOne({ _id: insertedId });
        }
        await tasks.insertOne({
            status: 'PENDING',
            discordUserId: 'away',
            deadline: null,
            pausedAt: at(1),
            durationMs: 1,
        });
        await tasks.insertOne({ status: 'LATE', discordUserId: 'back', deadline: null, durationMs: 1 });
        await step.verify(context, 'up');
    });

    test('lengths are written in batches', async () => {
        const context = await emptyDatabase();
        const tasks = context.db.collection('assignments');
        await tasks.insertMany(
            Array.from({ length: 1_001 }, () => ({
                discordUserId: 'back',
                roleName: 'VA',
                taskType: 'skit',
                status: 'COMPLETED',
                deadline: at(1),
            })),
        );
        await step.up(context);
        assert.equal(await tasks.countDocuments({ durationMs: 2 * WEEK }), 1_001);
    });

    test('an empty database needs no writes', async () => {
        const context = await emptyDatabase();
        await step.up(context);
        await step.verify(context, 'up');
    });
});
