import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import {
    NOW,
    HOUR,
    DAY,
    MISSING,
    at,
    User,
    Assignment,
    tasks,
    members,
    member,
    task,
    stored,
    storedMember,
    dump,
    failing,
    assertPlain,
    newTask,
    useRepositories,
} from './repositorySupport.js';

const LEGACY = { bypassDocumentValidation: true };

useRepositories();

const collect = async (pages) => {
    const all = [];
    for await (const page of pages) all.push(page);
    return all;
};

describe('creating a task', () => {
    test('stores it without touching the member and returns plain data', async () => {
        const user = await member();
        const created = await tasks.create(newTask(user, { taskName: 'N', description: 'D', customExtension: DAY }));
        assertPlain(created);
        assert.deepEqual(created, {
            id: created.id,
            memberId: user._id.toString(),
            discordUserId: '11',
            roleCategoryId: '1',
            roleName: 'VA',
            taskType: 'skit',
            taskName: 'N',
            description: 'D',
            assignedAt: NOW,
            deadline: at(DAY),
            pausedAt: null,
            durationMs: DAY,
            hasExtended: false,
            extensionCount: 0,
            customExtension: DAY,
            submissionChannelId: null,
            firstReminderSent: false,
            finalReminderSent: false,
            status: 'PENDING',
            completedAt: null,
        });
        assert.equal((await storedMember()).assignments, undefined);
        const plain = await tasks.create(newTask(user));
        assert.deepEqual([plain.taskName, plain.description, plain.customExtension], ['', '', null]);
    });

    test('stores nothing when the member cannot be read', async (t) => {
        const user = await member();
        const original = await dump();
        failing(t, User, 'findById');
        await assert.rejects(tasks.create(newTask(user)), /write failed/);
        t.mock.reset();
        assert.equal(await dump(), original);
    });

    test('stores nothing when the member is gone', async () => {
        await assert.rejects(tasks.create(newTask({ _id: MISSING, discordId: '9' })), { message: 'MEMBER_NOT_FOUND' });
        assert.equal(await Assignment.countDocuments(), 0);
    });
});

describe('reading tasks', () => {
    test('finds one by id with its member, and copes with a missing task or member', async () => {
        const user = await member();
        const found = await tasks.findById(await task(user));
        assertPlain(found);
        assertPlain(found.member);
        assert.deepEqual([found.memberId, found.member.username], [user._id.toString(), 'member.11']);
        const orphan = await tasks.findById(await task(user, { userId: MISSING }));
        assert.deepEqual([orphan.member, orphan.memberId], [null, '']);
        assert.equal(await tasks.findById(MISSING), null);
    });

    test('finds one by exact name or type for that member only', async () => {
        const user = await member();
        const named = await task(user, { taskName: 'Intro', taskType: 'story' });
        assert.equal((await tasks.findByIdentifier('11', 'Intro')).id, named);
        assert.equal((await tasks.findByIdentifier('11', 'story')).id, named);
        assert.equal(await tasks.findByIdentifier('11', 'intro'), null);
        assert.equal(await tasks.findByIdentifier('12', 'Intro'), null);
    });

    test('lists a member open tasks, pending and late, oldest first', async () => {
        const user = await member();
        const other = await member('12');
        const open = [await task(user, { status: 'LATE' }), await task(user)];
        await task(user, { status: 'COMPLETED' });
        await task(user, { status: 'EXCUSED' });
        await task(other);
        const listed = await tasks.listOpen('11');
        assert.deepEqual(
            listed.map(({ id, status }) => [id, status]),
            [
                [open[0], 'LATE'],
                [open[1], 'PENDING'],
            ],
        );
        assert.deepEqual(await tasks.listOpen('99'), []);
    });

    test('pages pending tasks past their deadline by deadline, ties in id order', async () => {
        const user = await member();
        const last = await task(user, { deadline: at(-1) });
        await task(user, { deadline: NOW });
        await task(user, { deadline: at(-DAY), status: 'LATE' });
        const orphan = await task(user, { deadline: at(-DAY), userId: MISSING });
        const tied = await task(user, { deadline: at(-DAY) });
        const earliest = await task(user, { deadline: at(-2 * DAY) });
        const pages = await collect(tasks.overdue(2));
        assert.deepEqual(
            pages.map((page) => page.map(({ id }) => id)),
            [
                [earliest, orphan],
                [tied, last],
            ],
        );
        assert.equal(pages[0][1].memberId, MISSING);
        assertPlain(pages[0][0]);
        assert.deepEqual(
            (await collect(tasks.overdue())).flat().map(({ id }) => id),
            [earliest, orphan, tied, last],
        );
    });

    test('history filters by member, text, status and role, newest first and limited', async () => {
        const user = await member();
        await task(user, { taskName: 'a.b', assignedAt: at(-1 * DAY) });
        await task(user, { taskName: 'axb', assignedAt: at(-2 * DAY), status: 'LATE', roleName: 'Editor' });
        await task(await member('12'), { taskName: 'other', assignedAt: at(-3 * DAY) });
        const names = async (filters) => (await tasks.listHistory(filters)).map(({ taskName }) => taskName);
        assert.deepEqual(await names(), ['a.b', 'axb', 'other']);
        assert.deepEqual(await names({ discordUserId: '12' }), ['other']);
        assert.deepEqual(await names({ taskName: 'A.B' }), ['a.b']);
        assert.deepEqual(await names({ status: 'late' }), ['axb']);
        assert.deepEqual(await names({ roleName: 'edit' }), ['axb']);
        assert.deepEqual(await names({ limit: 1 }), ['a.b']);
        assert.deepEqual(await names({ taskName: 'SKIT', limit: null }), ['a.b', 'axb', 'other']);
    });

    test('history returns 50 tasks by default', async () => {
        const user = await member();
        for (let index = 0; index < 51; index += 1) await task(user);
        assert.equal((await tasks.listHistory()).length, 50);
    });

    const THRESHOLDS = {
        SHORT_TASK: { duration: 7 * DAY, firstReminder: 2 * DAY, finalReminder: 12 * HOUR },
        MEDIUM_TASK: { duration: 14 * DAY, firstReminder: 4 * DAY, finalReminder: DAY },
        LONG_TASK: { firstReminder: 7 * DAY, finalReminder: 3 * DAY },
    };

    for (const [label, duration, remaining, sent, expected] of [
        ['short, at the first threshold', 7 * DAY, 2 * DAY, {}, 'first'],
        ['short, just before it', 7 * DAY, 2 * DAY + 1, {}, null],
        ['medium by one millisecond', 7 * DAY + 1, 4 * DAY, {}, 'first'],
        ['medium at its longest', 14 * DAY, 4 * DAY + 1, {}, null],
        ['long', 14 * DAY + 1, 7 * DAY, {}, 'first'],
        ['short, final', 7 * DAY, 12 * HOUR, { firstReminderSent: true }, 'final'],
        ['both due', 7 * DAY, 12 * HOUR, {}, 'final'],
        ['long, at the edge of the window', 30 * DAY, 7 * DAY, {}, 'first'],
        ['long, beyond the window', 30 * DAY, 7 * DAY + 1, {}, null],
        ['short, before final', 7 * DAY, 12 * HOUR + 1, { firstReminderSent: true }, null],
        ['both sent', 7 * DAY, HOUR, { firstReminderSent: true, finalReminderSent: true }, null],
        ['due this instant', 7 * DAY, 0, {}, null],
        ['not pending', 7 * DAY, HOUR, { status: 'LATE' }, null],
    ]) {
        test(`due reminders: ${label}`, async () => {
            const deadline = at(remaining);
            await task(await member(), { deadline, assignedAt: new Date(deadline.getTime() - duration), ...sent });
            const due = (await collect(tasks.dueReminders(THRESHOLDS))).flat();
            assert.deepEqual(
                due.map(({ reminderType }) => reminderType),
                expected ? [expected] : [],
            );
            for (const { task: dueTask } of due) assertPlain(dueTask);
        });
    }

    test('fills defaults for legacy rows', async () => {
        const { insertedId } = await Assignment.collection.insertOne(
            {
                userId: new mongoose.Types.ObjectId(),
                discordUserId: '11',
                roleCategoryId: '1',
                taskType: 'skit',
                deadline: at(DAY),
                status: 'PENDING',
            },
            LEGACY,
        );
        const legacy = await tasks.findById(insertedId.toString());
        assert.deepEqual(
            [legacy.roleName, legacy.taskName, legacy.description, legacy.extensionCount, legacy.completedAt],
            ['', '', '', 0, null],
        );
        assert.deepEqual(legacy.assignedAt, insertedId.getTimestamp());
        await Assignment.collection.updateOne({ _id: insertedId }, { $unset: { status: '' } }, LEGACY);
        assert.equal((await tasks.findByIdentifier('11', 'skit')).status, 'PENDING');
        await User.collection.insertOne({ discordId: '11' }, LEGACY);
        const person = await members.findByDiscordId('11');
        assert.deepEqual(
            [person.username, person.strikes, person.isOnHiatus, person.isDeboarded, person.deboardedAt, person.roles],
            [null, 0, false, false, null, []],
        );
        assert.match(person.deboardedMessage, /Scouted in a different SEKAI/);
        assert.deepEqual(await members.listFree(), [
            { discordId: '11', username: null, isOnHiatus: false, lastTask: null },
        ]);
        assert.deepEqual(await members.findAvailability('11'), {
            discordId: '11',
            username: null,
            isOnHiatus: false,
            isDeboarded: false,
            isFree: true,
            activeTask: null,
            lastTask: null,
        });
        const profile = await members.findProfile('11');
        assert.deepEqual(
            [profile.counts, profile.open, profile.recentCompleted],
            [{ total: 1, pending: 1, completed: 0, late: 0, excused: 0 }, [], []],
        );
        assert.equal(await members.addStrike('11'), 0);
    });
});

describe('single-task writes', () => {
    test('marks reminders and the submission channel', async () => {
        const id = await task(await member());
        await tasks.markReminderSent(id, 'first');
        assert.deepEqual([(await stored(id)).firstReminderSent, (await stored(id)).finalReminderSent], [true, false]);
        await tasks.markReminderSent(id, 'final');
        assert.equal((await stored(id)).finalReminderSent, true);
        const skipped = await task(await storedMember());
        await tasks.markReminderSent(skipped, 'final');
        assert.deepEqual(
            [(await stored(skipped)).firstReminderSent, (await stored(skipped)).finalReminderSent],
            [true, true],
        );
        await tasks.setSubmissionChannel(id, '700');
        assert.equal((await stored(id)).submissionChannelId, '700');
    });

    test('completes a pending or late task once', async () => {
        const user = await member();
        for (const status of ['PENDING', 'LATE']) {
            const id = await task(user, { status });
            const done = await tasks.complete(id);
            assertPlain(done);
            assert.deepEqual([done.status, done.completedAt], ['COMPLETED', NOW]);
            assert.equal(await tasks.complete(id), null);
        }
        assert.equal(await tasks.complete(await task(user, { status: 'EXCUSED' })), null);
    });

    test('extends up to twice', async () => {
        const id = await task(await member());
        const once = await tasks.extend(id, DAY);
        assert.deepEqual([once.extensionCount, once.hasExtended, once.deadline], [1, true, at(6 * DAY)]);
        assert.equal((await tasks.extend(id, DAY)).extensionCount, 2);
        await assert.rejects(tasks.extend(id, DAY), { message: 'ALREADY_EXTENDED' });
        const unset = await task(await member('12'));
        const _id = new mongoose.Types.ObjectId(unset);
        await Assignment.collection.updateOne({ _id }, { $unset: { extensionCount: '' } }, LEGACY);
        assert.equal((await tasks.extend(unset, DAY)).extensionCount, 1);
    });

    test('refuses unusable lengths and missing tasks', async () => {
        for (const length of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, undefined]) {
            await assert.rejects(tasks.extend(MISSING, length), { message: 'INVALID_EXTENSION' });
        }
        await assert.rejects(tasks.extend(MISSING, 1), { message: 'TASK_NOT_FOUND' });
        await assert.rejects(tasks.extend('nope', 1), { name: 'CastError' });
    });
});

describe('completing with a strike removed', () => {
    test('does both, never below zero, and only once', async () => {
        const user = await member('11', { strikes: 2 });
        const id = await task(user);
        const result = await tasks.completeAndForgive(id);
        assert.deepEqual([result.task.status, result.strikes], ['COMPLETED', 1]);
        assert.equal(await tasks.completeAndForgive(id), null);
        assert.equal((await storedMember()).strikes, 1);
        await User.updateOne({ discordId: '11' }, { strikes: 0 });
        assert.equal((await tasks.completeAndForgive(await task(user))).strikes, 0);
    });

    test('completes even when the member record is gone', async () => {
        const result = await tasks.completeAndForgive(await task(await member(), { userId: MISSING }));
        assert.deepEqual([result.task.status, result.strikes], ['COMPLETED', null]);
    });

    test('changes nothing when the strike cannot be removed', async (t) => {
        const id = await task(await member('11', { strikes: 1 }));
        const original = await dump();
        failing(t, User, 'findOneAndUpdate');
        await assert.rejects(tasks.completeAndForgive(id), /write failed/);
        assert.equal(await dump(), original);
    });
});

describe('marking late with a strike', () => {
    const overdue = async (extra = {}) => task(await member('11', extra), { deadline: at(-HOUR) });

    test('does both and stops at three strikes', async () => {
        const id = await overdue({ strikes: 2 });
        assert.deepEqual(await tasks.markLateAndStrike(id), { outcome: 'late', change: { from: 2, to: 3 } });
        const late = await stored(id);
        assert.deepEqual([late.status, late.lateNotice, late.lateStrikes], ['LATE', true, 3]);
        const user = await storedMember();
        const again = await task(user, { deadline: at(-HOUR) });
        assert.deepEqual(await tasks.markLateAndStrike(again), { outcome: 'late', change: { from: 3, to: 3 } });
        const { lateStrikes, lateStrikeAdded } = await stored(again);
        assert.deepEqual([late.lateStrikeAdded, lateStrikes, lateStrikeAdded], [true, 3, false]);
    });

    test('skips a task that is no longer pending or no longer overdue', async () => {
        const id = await overdue();
        await tasks.complete(id);
        assert.deepEqual(await tasks.markLateAndStrike(id), { outcome: 'skipped' });
        assert.equal((await stored(id)).status, 'COMPLETED');
        const extended = await task(await storedMember(), { deadline: at(HOUR) });
        assert.deepEqual(await tasks.markLateAndStrike(extended), { outcome: 'skipped' });
        assert.equal((await storedMember()).strikes, 0);
    });

    test('keeps the task late when the member record is gone', async () => {
        const id = await task(await member(), { deadline: at(-HOUR), userId: MISSING });
        assert.deepEqual(await tasks.markLateAndStrike(id), { outcome: 'late', change: null });
        const late = await stored(id);
        assert.deepEqual([late.status, late.lateNotice, late.lateStrikes], ['LATE', undefined, undefined]);
    });

    test('counts a member record with no strike field as none, as adding a strike does', async () => {
        const { insertedId } = await User.collection.insertOne(
            { discordId: '11', isOnHiatus: false, isDeboarded: false, profileVisibility: 'private' },
            LEGACY,
        );
        const id = await task({ _id: insertedId, discordId: '11' }, { deadline: at(-HOUR) });
        assert.deepEqual(await tasks.markLateAndStrike(id), { outcome: 'late', change: { from: 0, to: 0 } });
        assert.equal((await stored(id)).lateStrikes, 0);
    });

    test('changes nothing when the strike cannot be added', async (t) => {
        const id = await overdue();
        const original = await dump();
        failing(t, User, 'findOneAndUpdate');
        await assert.rejects(tasks.markLateAndStrike(id), /write failed/);
        assert.equal(await dump(), original);
    });
});

describe('removing a task', () => {
    test('deletes only that task', async () => {
        const user = await member();
        const kept = await task(user);
        assert.equal(await tasks.remove(await task(user)), 'removed');
        assert.deepEqual(
            (await Assignment.find({}).lean()).map(({ _id }) => String(_id)),
            [kept],
        );
    });

    test('refuses a completed or missing task', async () => {
        const id = await task(await member(), { status: 'COMPLETED' });
        assert.equal(await tasks.remove(id), 'completed');
        assert.ok(await stored(id));
        assert.equal(await tasks.remove(MISSING), 'missing');
    });

    test('changes nothing when the delete fails', async (t) => {
        const id = await task(await member());
        const original = await dump();
        failing(t, Assignment, 'findOneAndDelete');
        await assert.rejects(tasks.remove(id), /write failed/);
        t.mock.reset();
        assert.equal(await dump(), original);
    });
});
