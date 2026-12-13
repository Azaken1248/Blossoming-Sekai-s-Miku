import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    NOW,
    DAY,
    MISSING,
    at,
    Assignment,
    User,
    members,
    member,
    task,
    stored,
    storedMember,
    dump,
    failing,
    assertPlain,
    withoutLength,
    useRepositories,
} from './repositorySupport.js';
import { searchGramsOf } from '../../Utils/domain/search.ts';

useRepositories();

const gramsOf = async (discordId) => (await User.findOne({ discordId }).select('+searchGrams').lean()).searchGrams;

describe('members', () => {
    test('finds or creates', async (t) => {
        t.mock.method(console, 'log', () => {});
        const { member: made, created } = await members.findOrCreate('21', 'new.one');
        assertPlain(made);
        assert.deepEqual([created, made.username, made.strikes, made.joinedAt], [true, 'new.one', 0, NOW]);
        const again = await members.findOrCreate('21', 'renamed');
        assert.deepEqual([again.created, again.member.username], [false, 'new.one']);
        assert.deepEqual(await gramsOf('21'), searchGramsOf('21', 'new.one'));
        assert.equal(await members.findByDiscordId('99'), null);
        assert.equal(await members.findProfile('99'), null);
        assert.equal(await members.findAvailability('99'), null);
    });

    test('reads many members by record id in one query, without their task lists', async () => {
        const one = await member('11', { isOnHiatus: true });
        const two = await member('12');
        await member('13');
        await task(one);
        const found = await members.findByIds([one._id.toString(), two._id.toString(), MISSING]);
        found.forEach(assertPlain);
        assert.deepEqual(found.map(({ discordId, isOnHiatus }) => [discordId, isOnHiatus]).sort(), [
            ['11', true],
            ['12', false],
        ]);
        assert.ok(found.every((record) => !('assignments' in record)));
        assert.deepEqual(await members.findByIds([]), []);
    });

    test('reads a profile as counts, its open tasks oldest first and its five most recently finished', async () => {
        const user = await member();
        const other = await member('12');
        await task(other, { status: 'COMPLETED' });
        const open = [await task(user), await task(user, { status: 'LATE' }), await task(user)];
        const done = [];
        for (let index = 0; index < 6; index += 1)
            done.push(await task(user, { status: 'COMPLETED', completedAt: new Date(Date.UTC(2026, 0, 10 - index)) }));
        await task(user, { status: 'EXCUSED' });
        const profile = await members.findProfile('11');
        assertPlain(profile);
        assert.equal('assignments' in profile, false);
        assert.deepEqual(profile.counts, { total: 10, pending: 2, completed: 6, late: 1, excused: 1 });
        assert.deepEqual(
            profile.open.map(({ id }) => id),
            open,
        );
        assert.deepEqual(
            profile.recentCompleted.map(({ id }) => id),
            done.slice(0, 5),
        );
        [...profile.open, ...profile.recentCompleted].forEach(assertPlain);
        await member('13');
        const none = await members.findProfile('13');
        assert.deepEqual(
            [none.discordId, none.counts, none.open, none.recentCompleted],
            ['13', { total: 0, pending: 0, completed: 0, late: 0, excused: 0 }, [], []],
        );
    });

    test('knows who is active', async () => {
        await member('11');
        await member('12', { isDeboarded: true });
        assert.deepEqual(
            [await members.isActive('11'), await members.isActive('12'), await members.isActive('13')],
            [true, false, false],
        );
    });

    test('a saved member keeps its search pieces in step with its name and id, and only rewrites them when those change', async () => {
        const saved = await User.create({ discordId: '41', username: 'Miku' });
        assert.deepEqual(await gramsOf('41'), searchGramsOf('41', 'Miku'));
        const loaded = await User.findOne({ discordId: '41' }).select('+searchGrams');
        loaded.searchGrams = ['kept'];
        loaded.strikes = 1;
        await loaded.save();
        assert.deepEqual(await gramsOf('41'), ['kept']);
        loaded.username = 'Rin';
        await loaded.save();
        assert.deepEqual(await gramsOf('41'), searchGramsOf('41', 'Rin'));
        loaded.discordId = '42';
        await loaded.save();
        assert.deepEqual(await gramsOf('42'), searchGramsOf('42', 'Rin'));
        assert.equal(saved.isNew, false);
    });

    test('deboards once and reactivates, renaming only when asked', async () => {
        await member();
        const gone = await members.deboard('11', 'Bye');
        assert.deepEqual([gone.isDeboarded, gone.deboardedAt, gone.deboardedMessage], [true, NOW, 'Bye']);
        assert.equal(await members.deboard('11', 'Again'), null);
        assert.equal(await members.deboard('99', 'x'), null);
        const back = await members.reactivate('11');
        assert.deepEqual([back.isDeboarded, back.deboardedAt, back.username], [false, null, 'member.11']);
        assert.deepEqual(await gramsOf('11'), searchGramsOf('11', 'member.11'));
        assert.equal((await members.reactivate('11', 'renamed')).username, 'renamed');
        assert.deepEqual(await gramsOf('11'), searchGramsOf('11', 'renamed'));
        assert.equal('searchGrams' in (await User.findOne({ discordId: '11' }).lean()), false);
        assert.equal(await members.reactivate('99', 'x'), null);
    });

    test('strikes stay between zero and three, and report a missing member', async () => {
        await member();
        const counts = [];
        for (let index = 0; index < 4; index += 1) counts.push(await members.addStrike('11'));
        for (let index = 0; index < 4; index += 1) counts.push(await members.removeStrike('11'));
        assert.deepEqual(counts, [1, 2, 3, 3, 2, 1, 0, 0]);
        assert.deepEqual([await members.addStrike('99'), await members.removeStrike('99')], [null, null]);
    });

    test('counts and pages members with strikes, most first', async () => {
        await member('11', { strikes: 1 });
        await member('12');
        await member('13', { strikes: 3 });
        await member('14', { strikes: 1 });
        const ids = async (skip, limit) =>
            (await members.pageWithStrikes(skip, limit)).map(({ discordId }) => discordId);
        assert.equal(await members.countWithStrikes(), 3);
        assert.deepEqual(await ids(0, 2), ['13', '11']);
        assert.deepEqual(await ids(2, 2), ['14']);
    });

    test('lists free members and reports availability', async () => {
        const busy = await member('11');
        await task(busy, { status: 'LATE' });
        const done = await task(busy, { status: 'COMPLETED', completedAt: at(-DAY) });
        const free = await member('12', { isOnHiatus: true });
        const last = await task(free, { status: 'COMPLETED', deadline: at(-DAY) });
        const listed = await members.listFree();
        assert.deepEqual(
            listed.map(({ discordId, isOnHiatus, lastTask }) => [discordId, isOnHiatus, lastTask.id]),
            [['12', true, last]],
        );
        const availability = await members.findAvailability('11');
        assert.deepEqual(
            [availability.isFree, availability.activeTask.status, availability.lastTask.id],
            [false, 'LATE', done],
        );
        assert.equal((await members.findAvailability('12')).isFree, true);
    });

    test('gives every free member their own latest finished task', async () => {
        const first = await member('11');
        await task(first, { status: 'COMPLETED', deadline: at(-3 * DAY) });
        const firstLast = await task(first, { status: 'COMPLETED', deadline: at(-DAY) });
        await task(first, { status: 'EXCUSED', deadline: at(DAY) });
        const second = await member('12');
        const secondLast = await task(second, { status: 'COMPLETED', deadline: at(-2 * DAY) });
        await member('13');
        const listed = await members.listFree();
        assert.deepEqual(
            listed.map(({ discordId, username, lastTask }) => [discordId, username, lastTask?.id ?? null]),
            [
                ['11', 'member.11', firstLast],
                ['12', 'member.12', secondLast],
                ['13', 'member.13', null],
            ],
        );
        listed.flatMap(({ lastTask }) => (lastTask ? [lastTask] : [])).forEach(assertPlain);
    });

    test('reports the open task and the latest finished one, by finish time then deadline', async () => {
        const user = await member('11');
        await task(user, { status: 'COMPLETED', completedAt: at(-2 * DAY), deadline: at(DAY) });
        const latest = await task(user, { status: 'COMPLETED', completedAt: at(-DAY), deadline: at(-5 * DAY) });
        await task(user, { status: 'PENDING', deadline: at(DAY) });
        const later = await task(user, { status: 'LATE', deadline: at(2 * DAY) });
        const availability = await members.findAvailability('11');
        assert.deepEqual(
            [availability.isFree, availability.activeTask.id, availability.lastTask.id, availability.username],
            [false, later, latest, 'member.11'],
        );
        assertPlain(availability.activeTask);
        assertPlain(availability.lastTask);
    });
});

describe('hiatus', () => {
    test('pauses pending tasks only, leaving no deadline', async () => {
        const user = await member();
        const pending = await task(user, { firstReminderSent: true });
        const late = await task(user, { status: 'LATE' });
        const already = await task(user, { deadline: null, pausedAt: at(-DAY) });
        assert.equal(await members.startHiatus('11'), 1);
        assert.equal((await storedMember()).isOnHiatus, true);
        const paused = await stored(pending);
        assert.deepEqual(
            [paused.deadline, paused.pausedAt, paused.firstReminderSent, paused.finalReminderSent],
            [null, NOW, true, false],
        );
        assert.deepEqual([(await stored(late)).deadline, (await stored(late)).pausedAt], [at(5 * DAY), null]);
        assert.deepEqual((await stored(already)).pausedAt, at(-DAY));
        assert.equal(await members.startHiatus('99'), 0);
    });

    test('changes nothing when the tasks cannot be paused', async (t) => {
        await task(await member());
        const original = await dump();
        failing(t, Assignment, 'updateMany');
        await assert.rejects(members.startHiatus('11'), /write failed/);
        assert.equal(await dump(), original);
    });

    test('restarts paused tasks with their full length and leaves those without one paused', async () => {
        const user = await member('11', { isOnHiatus: true });
        const paused = {
            deadline: null,
            pausedAt: at(-DAY),
            extensionCount: 1,
            firstReminderSent: true,
            finalReminderSent: true,
        };
        const skit = await task(user, { ...paused, durationMs: 2 * DAY });
        const custom = await task(user, { taskType: 'custom', ...paused });
        await withoutLength(custom);
        const running = await task(user, { firstReminderSent: true });
        const ended = await members.endHiatus('11');
        assert.deepEqual([ended.restored.map(({ id }) => id), ended.skipped.map(({ id }) => id)], [[skit], [custom]]);
        assert.deepEqual(ended.restored[0].deadline, at(2 * DAY));
        const restored = await stored(skit);
        assert.deepEqual(
            [restored.deadline, restored.pausedAt, restored.extensionCount, restored.firstReminderSent],
            [at(2 * DAY), null, 1, false],
        );
        assert.equal(restored.finalReminderSent, false);
        assert.deepEqual([(await stored(custom)).deadline, (await stored(custom)).firstReminderSent], [null, true]);
        assert.deepEqual(
            [(await stored(running)).deadline, (await stored(running)).firstReminderSent],
            [at(5 * DAY), true],
        );
        assert.equal((await storedMember()).isOnHiatus, false);
        assert.equal(await members.endHiatus('11'), null);
        assert.equal(await members.endHiatus('99'), null);
    });

    test('changes nothing when a later task cannot be restored', async (t) => {
        const user = await member('11', { isOnHiatus: true });
        await task(user, { deadline: null, pausedAt: at(-DAY), durationMs: DAY });
        await task(user, { deadline: null, pausedAt: at(-DAY), durationMs: DAY });
        const original = await dump();
        const updateOne = Assignment.updateOne;
        let calls = 0;
        t.mock.method(Assignment, 'updateOne', function (...args) {
            calls += 1;
            if (calls === 2) throw new Error('write failed');
            return updateOne.apply(this, args);
        });
        await assert.rejects(members.endHiatus('11'), /write failed/);
        assert.equal(await dump(), original);
    });
});
