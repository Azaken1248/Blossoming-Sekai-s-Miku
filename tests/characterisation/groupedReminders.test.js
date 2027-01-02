import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../support/guild.js';
import { DAY, NOW, ROLE, run, seedTask, useCharacterisation } from './harness.js';

const state = useCharacterisation('grouped_reminders');
const HOUR = 60 * 60 * 1000;
const ahead = (ms) => new Date(NOW + ms);
const stamp = (ms, style) => `<t:${String((NOW + ms) / 1000)}:${style}>`;
const line = (name, ms, role = 'VA') => `• **${name}** (${role}): ${stamp(ms, 'F')} (${stamp(ms, 'R')})`;
const due = (taskName, ms, fields = {}, user = state.cast.va) =>
    seedTask(state, user, { taskName, deadline: ahead(ms), assignedAt: ahead(-20 * DAY), ...fields });
const hourlyRun = async () => {
    await state.bot.ready();
    const sent = state.world.take().filter(({ kind }) => kind === 'channelSend');
    const to = (channel) => sent.filter(({ target }) => target === channel).map(({ payload }) => payload);
    return { reminders: to(config.REMINDER_CHANNEL_ID).map(({ content }) => content), log: to(config.LOG_CHANNEL_ID) };
};
const taskNow = ({ _id }) => state.Assignment.findById(_id).lean();
const strikesOf = async (user) => (await state.User.findOne({ discordId: user.id }).lean()).strikes;
const postponements = async () => {
    const { default: AuditEvent } = await import('../../DB/Schemas/auditEvent.ts');
    return AuditEvent.countDocuments({ action: 'task.postponed' });
};

describe('several tasks due around the same time', () => {
    test('are one message per member, and tasks further apart stay separate', async () => {
        const { va, editor } = state.cast;
        await due('Skit', 20 * HOUR);
        await due('Cover', 30 * HOUR);
        await due('Story', 4 * DAY);
        await due('MV', 20 * HOUR, { roleCategoryId: ROLE.EDITOR }, editor);
        const { reminders, log } = await hourlyRun();
        assert.equal(reminders.length, 3);
        assert.equal(
            reminders.find((text) => text.includes('Skit')),
            [
                '🚨 **FINAL REMINDER**',
                `<@${va.id}> You have **2 tasks** due very soon!`,
                line('Skit', 20 * HOUR),
                line('Cover', 30 * HOUR),
                "You can do this! The deadlines are almost here, so let's give it our all~ ♪",
            ].join('\n'),
        );
        assert.match(
            reminders.find((text) => text.includes('Story')),
            /^⏰ \*\*Friendly Reminder.*\n.*\*\*Story\*\* \(VA\) is due in \*\*4 day/,
        );
        assert.ok(reminders.find((text) => text.includes('MV')).includes(`<@${editor.id}> Your task`));
        assert.deepEqual(log, []);
        assert.deepEqual((await hourlyRun()).reminders, []);
    });

    test('share a first reminder too', async () => {
        await due('Skit', 3 * DAY);
        await due('Cover', 3 * DAY + HOUR);
        assert.deepEqual((await hourlyRun()).reminders, [
            [
                '⏰ **Friendly Reminder**',
                `<@${state.cast.va.id}> You have **2 tasks** due around the same time!`,
                line('Skit', 3 * DAY),
                line('Cover', 3 * DAY + HOUR),
                'Keep up the great work! ♪',
            ].join('\n'),
        ]);
    });
});

describe('after Miku was down', () => {
    test('a task nobody was warned about gets a day, no strike, and staff are told', async () => {
        const { va } = state.cast;
        const strikes = await strikesOf(va);
        const missed = await due('Skit', -2 * DAY);
        const { reminders, log } = await hourlyRun();
        assert.equal(reminders.length, 1);
        assert.ok(reminders[0].includes(`📅 Deadline: ${stamp(DAY, 'F')} (${stamp(DAY, 'R')})`));
        assert.ok(reminders[0].includes('due in **1 day(s)**'));
        assert.ok(
            reminders[0].endsWith(
                "\n🕐 Sorry, this reminder is late, and that's on me! You have **24 hours** from now, with no strike~",
            ),
        );
        assert.deepEqual(log, [
            {
                content: `🕐 **Late reminders**\nI was offline or could not post, so these final reminders went out late. Each task now has 24 hours from the reminder, with no strike:\n• <@${va.id}> **Skit** (VA): ${stamp(DAY, 'F')}\n`,
                allowedMentions: { parse: [] },
            },
        ]);
        const now = await taskNow(missed);
        assert.deepEqual([now.status, now.deadline, now.finalReminderSent], ['PENDING', ahead(DAY), true]);
        assert.equal(await strikesOf(va), strikes);
        assert.equal(await postponements(), 1);
    });

    test('a message for several tasks marks the ones whose deadline moved', async () => {
        await due('Skit', 20 * HOUR);
        await due('Cover', HOUR);
        const { reminders } = await hourlyRun();
        assert.deepEqual(reminders[0].split('\n').slice(2, 4), [line('Skit', 20 * HOUR), `${line('Cover', DAY)} 🕐`]);
        assert.ok(reminders[0].endsWith('Tasks with a 🕐 have **24 hours** from now, with no strike~'));
    });

    test('the extra day is given once: after it, the task goes late', async () => {
        const missed = await due('Skit', -HOUR);
        await hourlyRun();
        await state.Assignment.updateOne({ _id: missed._id }, { deadline: ahead(-HOUR) });
        await hourlyRun();
        assert.equal((await taskNow(missed)).status, 'LATE');
        assert.equal(await postponements(), 1);
    });

    test('nobody is struck while the reminder cannot be posted', async () => {
        const missed = await due('Skit', -HOUR);
        state.world.channels.delete(config.REMINDER_CHANNEL_ID);
        const { log } = await hourlyRun();
        const now = await taskNow(missed);
        assert.deepEqual([now.status, now.deadline, now.finalReminderSent], ['PENDING', ahead(-HOUR), false]);
        assert.deepEqual(log, []);
    });
});

describe('extra time cannot be farmed', () => {
    test('a second no with an hour left is not taken for a late reminder', async () => {
        const task = await due('Skit', 5 * DAY, { reviewTopUpUsed: true });
        state.cooldowns.clear();
        await run(state, state.world.command('submit', { user: state.cast.va, options: {}, subcommand: null }));
        const request = await state.TaskRequest.findOne({}).lean();
        await state.TaskRequest.updateOne({ _id: request._id }, { requestedAt: ahead(-2 * DAY) });
        await state.Assignment.updateOne({ _id: task._id }, { deadline: ahead(HOUR - 2 * DAY) });
        await run(state, state.world.button(`submit_deny_${request._id}`, { user: state.cast.owner }));
        state.world.take();
        assert.deepEqual((await hourlyRun()).reminders, []);
        assert.deepEqual((await taskNow(task)).deadline, ahead(HOUR));
    });
});
