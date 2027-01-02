import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../support/guild.js';
import { DAY, NOW, ROLE, run, seedTask, setUser, useCharacterisation } from './harness.js';

const state = useCharacterisation('waiting_reviews');
const HOUR = 60 * 60 * 1000;
const ago = (ms) => new Date(NOW - ms);
const ahead = (ms) => new Date(NOW + ms);
const stamp = (ms) => String((NOW + ms) / 1000);

const send = (name, user, options = {}) => {
    state.cooldowns.clear();
    return run(state, state.world.command(name, { user, options, subcommand: null }));
};
const press = (action, request) =>
    run(state, state.world.button(`${action}_${request._id}`, { user: state.cast.owner }));
const hourlyRun = () => state.bot.ready();
const sentTo = (channel) =>
    state.world
        .take()
        .filter(({ kind, target }) => kind === 'channelSend' && target === channel)
        .map(({ payload }) => payload.content);
const taskNow = ({ _id }) => state.Assignment.findById(_id).lean();
const strikesOf = async (user) => (await state.User.findOne({ discordId: user.id }).lean()).strikes;
const latest = () => state.TaskRequest.findOne({}).sort({ _id: -1 }).lean();
const audited = async () => {
    const { default: AuditEvent } = await import('../../DB/Schemas/auditEvent.ts');
    return (await AuditEvent.find({}).sort({ _id: 1 }).lean()).map(({ action }) => action);
};

const asked = async (name, { requested = -2 * DAY, due = -DAY, ...fields } = {}) => {
    const task = await seedTask(state, state.cast.va, {
        taskName: 'Skit',
        deadline: ahead(5 * DAY),
        assignedAt: ago(20 * DAY),
        ...fields,
    });
    await send(name, state.cast.va, name === 'extension' ? { reason: 'Exams' } : {});
    const request = await latest();
    await state.TaskRequest.updateOne({ _id: request._id }, { requestedAt: ahead(requested) });
    await state.Assignment.updateOne({ _id: task._id }, { deadline: ahead(due) });
    state.world.take();
    return { task, request };
};

describe('a task waiting for an answer', () => {
    for (const name of ['submit', 'extension']) {
        test(`gets no reminder and no strike after /${name} in time`, async () => {
            const { task } = await asked(name);
            const soon = await seedTask(state, state.cast.va, { taskName: 'Soon', deadline: ahead(HOUR) });
            await state.TaskRequest.create({
                kind: 'submission',
                taskId: String(soon._id),
                discordId: state.cast.va.id,
                requestedBy: state.cast.va.id,
                requestedAt: ago(HOUR),
                status: 'pending',
            });
            const strikes = await strikesOf(state.cast.va);
            await hourlyRun();
            assert.deepEqual(sentTo(config.REMINDER_CHANNEL_ID), []);
            assert.equal((await taskNow(task)).status, 'PENDING');
            assert.equal(await strikesOf(state.cast.va), strikes);
        });
    }

    test('still goes late when it was sent after the deadline', async () => {
        const { task } = await asked('submit', { requested: -HOUR, due: -2 * HOUR, finalReminderSent: true });
        await hourlyRun();
        assert.equal((await taskNow(task)).status, 'LATE');
    });

    test('shows since when on /tasks and /profile', async () => {
        await asked('submit', { due: 3 * DAY });
        await send('tasks', state.cast.va);
        const since = `⏳ Waiting for review since <t:${stamp(-2 * DAY)}:F>`;
        assert.ok(JSON.stringify(state.world.take()).includes(since));
        await send('profile', state.cast.va);
        assert.ok(JSON.stringify(state.world.take()).includes(since));
    });
});

describe('an answer after the deadline', () => {
    for (const [name, action] of [
        ['submit', 'submit_deny'],
        ['extension', 'extension_deny'],
    ]) {
        test(`no to /${name} leaves two days, tells the member and sends only the final reminder again`, async () => {
            const { task, request } = await asked(name, { finalReminderSent: true });
            await press(action, request);
            const told = state.world.take().filter(({ kind }) => kind === 'channelSend');
            assert.match(
                told[0].payload.content,
                new RegExp(
                    `was not approved.*\\n📅 You have until <t:${stamp(2 * DAY)}:F> \\(<t:${stamp(2 * DAY)}:R>\\)~$`,
                ),
            );
            const now = await taskNow(task);
            assert.deepEqual(
                [now.status, now.deadline, now.reviewTopUpUsed, now.firstReminderSent, now.finalReminderSent],
                ['PENDING', ahead(2 * DAY), true, true, false],
            );
        });
    }

    test('a second no only gives back what was left', async () => {
        const { task, request } = await asked('submit', {
            reviewTopUpUsed: true,
            requested: -2 * DAY,
            due: HOUR - 2 * DAY,
        });
        await press('submit_deny', request);
        const now = await taskNow(task);
        assert.deepEqual([now.deadline, now.finalReminderSent], [ahead(HOUR), true]);
    });

    test('a no with plenty of time left changes nothing', async () => {
        const { task, request } = await asked('submit', { due: 5 * DAY, firstReminderSent: true });
        await press('submit_deny', request);
        assert.ok(!JSON.stringify(state.world.take()).includes('You have until'));
        const now = await taskNow(task);
        assert.deepEqual([now.deadline, now.firstReminderSent, now.reviewTopUpUsed], [ahead(5 * DAY), true, undefined]);
    });

    test('a no to a late task changes no deadline', async () => {
        const { task, request } = await asked('submit', { due: -DAY });
        await state.Assignment.updateOne({ _id: task._id }, { status: 'LATE' });
        await press('submit_deny', request);
        assert.deepEqual((await taskNow(task)).deadline, ago(DAY));
    });

    test('a yes to an extension counts from the old deadline, and sets the reminders again', async () => {
        const { task, request } = await asked('extension', { firstReminderSent: true, finalReminderSent: true });
        await press('extension_approve', request);
        const now = await taskNow(task);
        assert.deepEqual(
            [now.status, now.deadline, now.extensionCount, now.firstReminderSent, now.finalReminderSent],
            ['PENDING', ahead(6 * DAY), 1, false, false],
        );
    });

    test('a yes that comes very late still leaves two days', async () => {
        const { task, request } = await asked('extension', { requested: -11 * DAY, due: -10 * DAY });
        await press('extension_approve', request);
        assert.deepEqual((await taskNow(task)).deadline, ahead(2 * DAY));
    });

    test('a yes to an extension puts a task that went late back to pending', async () => {
        const { task, request } = await asked('extension');
        await state.Assignment.updateOne({ _id: task._id }, { status: 'LATE' });
        await press('extension_approve', request);
        assert.equal((await taskNow(task)).status, 'PENDING');
    });
});

describe('a request nobody answers', () => {
    const LONG_AGO = { requested: -15 * DAY, due: -10 * DAY };

    for (const [name, kind, command] of [
        ['submit', 'submission', '/submit'],
        ['extension', 'extension', '/extension'],
    ]) {
        test(`/${name} closes after 14 days, gives time and tells the member and the staff once`, async () => {
            const { task } = await asked(name, LONG_AGO);
            await hourlyRun();
            const entries = state.world.take();
            const sent = (channel) =>
                entries
                    .filter(({ kind: type, target }) => type === 'channelSend' && target === channel)
                    .map(({ payload }) => payload.content);
            const [told, ...others] = sent(config.REMINDER_CHANNEL_ID);
            assert.deepEqual(others, []);
            assert.ok(told.includes(`<@${state.cast.va.id}>`) && told.includes(`\`${command}\``));
            assert.ok(told.endsWith(`📅 You have until <t:${stamp(2 * DAY)}:F> (<t:${stamp(2 * DAY)}:R>)~`));
            assert.equal(
                sent(config.LOG_CHANNEL_ID).filter((line) => line.includes('nobody answered within 14 days')).length,
                1,
            );
            assert.ok(JSON.stringify(entries).includes('⌛ Closed: nobody answered within 14 days.'));
            assert.equal((await latest()).status, 'expired');
            const now = await taskNow(task);
            assert.deepEqual([now.status, now.deadline], ['PENDING', ahead(2 * DAY)]);
            assert.ok((await audited()).includes(`${kind}.expired`));
            await hourlyRun();
            assert.deepEqual(sentTo(config.REMINDER_CHANNEL_ID), []);
        });
    }

    test('tells the member of a late task without promising time', async () => {
        const { task } = await asked('submit', LONG_AGO);
        await state.Assignment.updateOne({ _id: task._id }, { status: 'LATE' });
        await hourlyRun();
        const [told] = sentTo(config.REMINDER_CHANNEL_ID);
        assert.ok(told.includes('Nobody got to your submission') && !told.includes('You have until'));
        assert.deepEqual((await taskNow(task)).deadline, ago(10 * DAY));
    });

    test('ends quietly when the task is finished or gone', async () => {
        const { task } = await asked('submit', LONG_AGO);
        await state.Assignment.updateOne({ _id: task._id }, { status: 'COMPLETED', completedAt: ago(DAY) });
        await hourlyRun();
        assert.deepEqual(sentTo(config.REMINDER_CHANNEL_ID), []);
        assert.equal((await latest()).status, 'expired');
        await state.TaskRequest.updateMany({}, { status: 'pending' });
        await state.Assignment.deleteOne({ _id: task._id });
        await hourlyRun();
        assert.deepEqual(sentTo(config.REMINDER_CHANNEL_ID), []);
        assert.equal((await latest()).status, 'expired');
    });

    test('asking again before the hourly run keeps the time that is owed', async () => {
        for (const name of ['submit', 'extension']) {
            const { task, request } = await asked(name, LONG_AGO);
            await send(name, state.cast.va, name === 'extension' ? { reason: 'Exams' } : {});
            const again = await latest();
            assert.notEqual(String(again._id), String(request._id));
            assert.deepEqual([again.status, (await taskNow(task)).deadline], ['pending', ahead(2 * DAY)]);
            await state.Assignment.deleteMany({});
            await state.TaskRequest.deleteMany({});
        }
    });
});

describe('/extension after the deadline', () => {
    test('is refused, and says what to do instead', async () => {
        await setUser(state, state.cast.va, { strikes: 0 });
        await seedTask(state, state.cast.va, { taskName: 'Skit', roleCategoryId: ROLE.VA, deadline: ago(HOUR) });
        await send('extension', state.cast.va, { reason: 'Exams' });
        assert.ok(JSON.stringify(state.world.take()).includes("**Skit** has passed, so it can't be extended anymore"));
        assert.equal(await latest(), null);
    });
});
