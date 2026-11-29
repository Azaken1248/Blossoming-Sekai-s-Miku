import { before, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { guildSettings } from '../../Config/guildSettings.ts';
import { logger } from '../../Runtime/logger.ts';
import { captureLogs } from '../support/logs.js';

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse('2026-06-15T12:00:00.000Z');

const task = (id, fields = {}) => ({
    id,
    memberId: `m${id}`,
    discordUserId: `10000000000000000${id}`,
    roleCategoryId: '1449411540351713503',
    roleName: 'VA',
    taskType: 'skit',
    taskName: `Task ${id}`,
    description: '',
    assignedAt: new Date(NOW - 10 * 24 * HOUR),
    deadline: new Date(NOW + 2 * 24 * HOUR),
    hasExtended: false,
    extensionCount: 0,
    customExtension: null,
    submissionChannelId: null,
    firstReminderSent: false,
    finalReminderSent: false,
    status: 'PENDING',
    completedAt: null,
    ...fields,
});

const service = {};
const resetService = () => {
    service.pending = async () => [task('1')];
    service.sendReminders = async ({ send, skip }) => {
        await send(task('1'), 'first');
        skip(task('2'));
        return { done: 1, skipped: 1 };
    };
    service.strikeOverdue = async ({ struck, skip }) => {
        await struck(task('3'), 1);
        for (const reason of ['hiatus', 'orphaned', 'changed', 'noMemberRecord']) skip(task('4'), reason);
        return { done: 1, skipped: 4 };
    };
};

let scheduler;
let channels;

const guild = () => ({
    channels: { cache: channels },
    members: { fetch: async () => null },
});

const clientWith = (found = guild()) => ({ guilds: { cache: { first: () => found } } });

const channel = () => {
    const sent = [];
    return { sent, send: async (payload) => sent.push(payload) };
};

before(async () => {
    scheduler = await import('../../Discord/scheduler.ts');
    const { reminderService } = await import('../../Services/index.ts');
    for (const name of ['pending', 'sendReminders', 'strikeOverdue']) {
        mock.method(reminderService, name, (...args) => service[name](...args));
    }
});

beforeEach(() => {
    resetService();
    const { log, reminder } = guildSettings.current().channels;
    channels = new Map([
        [log, channel()],
        [reminder, channel()],
    ]);
});

describe('runScheduler', () => {
    test('skips a run when the bot is in no server', async (t) => {
        const logs = captureLogs(t);
        assert.equal(await scheduler.runScheduler({ guilds: { cache: { first: () => undefined } } }), null);
        assert.deepEqual(
            logs.lines.map(({ level, event }) => [level, event]),
            [['warn', 'scheduler.no_guild']],
        );
    });

    test('logs one summary line, with per-task lines at debug only', async (t) => {
        const logs = captureLogs(t);
        let pendingCalls = 0;
        const pending = service.pending;
        service.pending = async () => {
            pendingCalls += 1;
            return pending();
        };
        const tally = await scheduler.runScheduler(clientWith(), true);
        assert.deepEqual(tally, {
            reminders: { sent: 1, skipped: 1, channelMissing: 0 },
            overdue: { struck: 1, hiatus: 1, orphaned: 1, changed: 1, noMemberRecord: 1, channelMissing: 0 },
        });
        assert.equal(pendingCalls, 0);
        assert.deepEqual(
            logs.lines.map(({ level, event, reason }) => [level, event, reason]),
            [
                ['warn', 'scheduler.overdue_skipped', 'orphaned'],
                ['warn', 'scheduler.overdue_skipped', 'noMemberRecord'],
                ['info', 'scheduler.run', undefined],
            ],
        );
        const run = logs.lines.at(-1);
        assert.equal(run.startup, true);
        assert.deepEqual(run.reminders, tally.reminders);
        assert.equal(typeof run.ms, 'number');
        assert.ok(!JSON.stringify(logs.lines).includes('Task 1'));
        const { log, reminder } = guildSettings.current().channels;
        assert.equal(channels.get(reminder).sent.length, 1);
        assert.equal(channels.get(log).sent.length, 1);
    });

    test('at debug level lists pending tasks and each step, by id only', async (t) => {
        const logs = captureLogs(t);
        const level = logger.level;
        logger.level = 'debug';
        t.after(() => {
            logger.level = level;
        });
        await scheduler.runScheduler(clientWith());
        assert.deepEqual(logs.events(), [
            'scheduler.pending',
            'scheduler.reminder_sent',
            'scheduler.reminder_skipped',
            'scheduler.task_late',
            'scheduler.overdue_skipped',
            'scheduler.overdue_skipped',
            'scheduler.overdue_skipped',
            'scheduler.overdue_skipped',
            'scheduler.run',
        ]);
        assert.deepEqual(
            Object.keys(logs.lines[0]).filter((key) => !['level', 'time', 'service'].includes(key)),
            ['event', 'taskId', 'memberId', 'deadline', 'firstReminderSent', 'finalReminderSent'],
        );
        assert.ok(!JSON.stringify(logs.lines).includes('Task '));
    });

    test('counts reminders and late notices whose channel is missing', async (t) => {
        const logs = captureLogs(t);
        channels = new Map();
        const tally = await scheduler.runScheduler(clientWith());
        assert.deepEqual([tally.reminders.channelMissing, tally.overdue.channelMissing], [1, 1]);
        assert.deepEqual(
            logs.lines
                .filter((line) => line.event === 'scheduler.channel_missing')
                .map(({ channel: which, taskId }) => [which, taskId]),
            [
                ['reminder', '1'],
                ['log', '3'],
            ],
        );
    });
});

describe('startScheduler', () => {
    test('runs at once, then every hour; a failed run is logged and the next one still runs', async (t) => {
        const logs = captureLogs(t);
        t.mock.timers.enable({ apis: ['setInterval'] });
        let clock = NOW;
        const running = await scheduler.startScheduler(clientWith(), () => clock);
        assert.equal(running.lastRunAt(), NOW);
        assert.ok(logs.events().includes('scheduler.started'));
        assert.equal(logs.lines.find((line) => line.event === 'scheduler.run').runId.length, 36);

        service.sendReminders = async () => {
            throw new Error('database unavailable');
        };
        clock = NOW + scheduler.SCHEDULER_INTERVAL_MS;
        t.mock.timers.tick(scheduler.SCHEDULER_INTERVAL_MS);
        await new Promise((resolve) => setImmediate(resolve));
        assert.deepEqual(logs.errors(), [['scheduler.failed', 'Error: database unavailable']]);
        assert.equal(running.lastRunAt(), NOW);

        resetService();
        clock = NOW + 2 * scheduler.SCHEDULER_INTERVAL_MS;
        t.mock.timers.tick(scheduler.SCHEDULER_INTERVAL_MS);
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(running.lastRunAt(), clock);
        await running.stop();
    });

    test('never runs twice at once, and stop waits for the run in progress', async (t) => {
        const logs = captureLogs(t);
        t.mock.timers.enable({ apis: ['setInterval'] });
        const running = await scheduler.startScheduler(clientWith());
        let release;
        service.sendReminders = () =>
            new Promise((resolve) => {
                release = () => resolve({ done: 0, skipped: 0 });
            });
        t.mock.timers.tick(scheduler.SCHEDULER_INTERVAL_MS);
        t.mock.timers.tick(scheduler.SCHEDULER_INTERVAL_MS);
        assert.ok(logs.events().includes('scheduler.overlap_skipped'));
        let stopped = false;
        const stopping = running.stop().then(() => {
            stopped = true;
        });
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(stopped, false);
        release();
        await stopping;
        assert.equal(stopped, true);
        const runs = logs.lines.filter((line) => line.event === 'scheduler.run').length;
        t.mock.timers.tick(scheduler.SCHEDULER_INTERVAL_MS);
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(logs.lines.filter((line) => line.event === 'scheduler.run').length, runs);
    });

    test('uses the real clock by default', async (t) => {
        captureLogs(t);
        t.mock.timers.enable({ apis: ['setInterval'] });
        const running = await scheduler.startScheduler(clientWith());
        assert.ok(Math.abs(running.lastRunAt() - Date.now()) < 5000);
        await running.stop();
    });
});

describe('schedulerHealthy', () => {
    test('needs a finished run within two intervals', () => {
        const at = (last) => ({ lastRunAt: () => last, stop: async () => {} });
        const interval = scheduler.SCHEDULER_INTERVAL_MS;
        assert.equal(scheduler.schedulerHealthy(scheduler.IDLE_SCHEDULER, NOW), false);
        assert.equal(scheduler.IDLE_SCHEDULER.lastRunAt(), null);
        assert.equal(scheduler.schedulerHealthy(at(null), NOW), false);
        assert.equal(scheduler.schedulerHealthy(at(NOW - 2 * interval), NOW), true);
        assert.equal(scheduler.schedulerHealthy(at(NOW - 2 * interval - 1), NOW), false);
    });
});
