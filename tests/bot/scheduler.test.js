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

const notice = (id, strikes, posted = false) => ({ task: task(id), strikes, added: true, posted });

const group = (reminderType, id) => ({ reminderType, reminders: [{ task: task(id), postponedFrom: null }] });
const GUILD = '800000000000000001';
const service = {};
const resetService = () => {
    service.excuseDeboarded = async (excused) => {
        excused(task('5'));
        return true;
    };
    service.closeUnanswered = async (announce) => {
        await announce({ request: { id: 'r6', kind: 'submission', messageId: null }, task: task('6') });
        return true;
    };
    service.sendReminders = async ({ send, skip }) => {
        await send(group('first', '1'));
        skip(task('2'), 'hiatus');
        skip(task('2'), 'review');
        return { done: 1, skipped: 2, failed: 0, finished: true };
    };
    service.strikeOverdue = async ({ struck, skip }) => {
        struck(task('3'), 1);
        for (const reason of ['hiatus', 'review', 'orphaned', 'changed', 'noMemberRecord']) skip(task('4'), reason);
        return { done: 1, skipped: 5, failed: 0, finished: true };
    };
    service.announceLate = async ({ announce }) => {
        const done = await announce(notice('3', 1));
        return { done: done ? 1 : 0, skipped: 0, failed: done ? 0 : 1, finished: true };
    };
    service.hold = (_name, work) => work(async () => true);
};

let scheduler;
let channels;
let members;

const guild = () => ({
    channels: { cache: channels },
    members: { fetch: async (id) => members.get(id) ?? null },
});

const clientWith = (found = guild()) => ({
    guilds: { cache: { get: (id) => (id === GUILD ? found : undefined) } },
});

const channel = (fails = false) => {
    const sent = [];
    return {
        sent,
        send: async (payload) => {
            if (fails) throw new Error('Missing Permissions');
            sent.push(payload);
        },
    };
};

before(async () => {
    scheduler = await import('../../Discord/scheduler.ts');
    const { leaseService, reminderService, reviewService } = await import('../../Services/index.ts');
    for (const name of ['excuseDeboarded', 'sendReminders', 'strikeOverdue', 'announceLate']) {
        mock.method(reminderService, name, (...args) => service[name](...args));
    }
    mock.method(reviewService, 'closeUnanswered', (...args) => service.closeUnanswered(...args));
    mock.method(leaseService, 'hold', (...args) => service.hold(...args));
});

beforeEach(() => {
    resetService();
    members = new Map();
    const { log, reminder } = guildSettings.current().channels;
    channels = new Map([
        [log, channel()],
        [reminder, channel()],
    ]);
});

const sentTo = (name) => channels.get(guildSettings.current().channels[name]).sent;

describe('runScheduler', () => {
    test('skips a run when the bot is not in the configured server', async (t) => {
        const logs = captureLogs(t);
        assert.equal(await scheduler.runScheduler(clientWith(), '800000000000000002'), null);
        assert.deepEqual(
            logs.lines.map(({ level, event, guildId }) => [level, event, guildId]),
            [['warn', 'scheduler.no_guild', '800000000000000002']],
        );
    });

    test('stands by when another copy holds the lease', async (t) => {
        const logs = captureLogs(t);
        const names = [];
        service.hold = async (name) => {
            names.push(name);
            return null;
        };
        assert.equal(await scheduler.runScheduler(clientWith(), GUILD, true), null);
        assert.deepEqual(names, [scheduler.SCHEDULER_LEASE]);
        assert.deepEqual(
            logs.lines.map(({ level, event, startup }) => [level, event, startup]),
            [['info', 'scheduler.standby', true]],
        );
        assert.deepEqual([sentTo('reminder'), sentTo('log')], [[], []]);
    });

    test('logs one summary line, with per-task lines at debug only', async (t) => {
        const logs = captureLogs(t);
        const checks = [];
        service.hold = async (_name, work) => {
            const keepGoing = async () => {
                checks.push('renew');
                return true;
            };
            return work(keepGoing);
        };
        for (const name of ['excuseDeboarded', 'closeUnanswered', 'sendReminders', 'strikeOverdue', 'announceLate']) {
            const original = service[name];
            service[name] = async (handlers, keepGoing) => {
                await keepGoing();
                return original(handlers);
            };
        }
        const tally = await scheduler.runScheduler(clientWith(), GUILD, true);
        assert.deepEqual(tally, {
            excused: 1,
            unanswered: { closed: 1, failed: 0 },
            reminders: { sent: 1, postponed: 0, skipped: { hiatus: 1, review: 1 }, failed: 0 },
            overdue: { struck: 1, hiatus: 1, review: 1, orphaned: 1, changed: 1, noMemberRecord: 1 },
            notices: { sent: 1, failed: 0 },
            roleRemovals: { failed: 0 },
            finished: true,
        });
        assert.equal(checks.length, 5);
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
        assert.deepEqual(run.notices, tally.notices);
        assert.equal(run.finished, true);
        assert.equal(typeof run.ms, 'number');
        assert.ok(!JSON.stringify(logs.lines).includes('Task 1'));
        assert.equal(sentTo('reminder').length, 2);
        assert.equal(sentTo('log').length, 2);
    });

    test('at debug level logs each step, by id only', async (t) => {
        const logs = captureLogs(t);
        const level = logger.level;
        logger.level = 'debug';
        t.after(() => {
            logger.level = level;
        });
        await scheduler.runScheduler(clientWith(), GUILD);
        assert.deepEqual(logs.events(), [
            'scheduler.task_excused',
            'scheduler.request_unanswered',
            'scheduler.reminder_sent',
            'scheduler.reminder_skipped',
            'scheduler.reminder_skipped',
            'scheduler.task_late',
            'scheduler.overdue_skipped',
            'scheduler.overdue_skipped',
            'scheduler.overdue_skipped',
            'scheduler.overdue_skipped',
            'scheduler.overdue_skipped',
            'scheduler.notice_sent',
            'scheduler.run',
        ]);
        assert.ok(!JSON.stringify(logs.lines).includes('Task '));
    });

    test('a reminder or notice whose channel is missing fails and is left for the next run', async (t) => {
        const logs = captureLogs(t);
        channels = new Map();
        const tally = await scheduler.runScheduler(clientWith(), GUILD);
        assert.deepEqual(
            [tally.unanswered, tally.reminders, tally.notices],
            [
                { closed: 0, failed: 1 },
                { sent: 0, postponed: 0, skipped: { hiatus: 1, review: 1 }, failed: 1 },
                { sent: 0, failed: 1 },
            ],
        );
        assert.deepEqual(
            logs.lines
                .filter((line) => line.event === 'scheduler.channel_missing')
                .map(({ channel: which, taskId }) => [which, taskId]),
            [
                ['reminder', '6'],
                ['log', '6'],
                ['reminder', '1'],
                ['log', '3'],
            ],
        );
    });

    test('a message Discord refuses fails alone and the run carries on', async (t) => {
        const logs = captureLogs(t);
        const { log, reminder } = guildSettings.current().channels;
        channels = new Map([
            [log, channel(true)],
            [reminder, channel(true)],
        ]);
        const tally = await scheduler.runScheduler(clientWith(), GUILD);
        assert.deepEqual([tally.reminders.failed, tally.overdue.struck, tally.notices.failed], [1, 1, 1]);
        assert.deepEqual(
            logs.lines
                .filter((line) => line.event === 'scheduler.send_failed')
                .map(({ channel: which, taskId, err }) => [which, taskId, err.message]),
            [
                ['reminder', '6', 'Missing Permissions'],
                ['log', '6', 'Missing Permissions'],
                ['reminder', '1', 'Missing Permissions'],
                ['log', '3', 'Missing Permissions'],
            ],
        );
    });

    test('a notice whose demotion fails is left for the next run', async (t) => {
        const logs = captureLogs(t);
        const { crewRoleIdsOf } = await import('../../Config/guildSettings.ts');
        const [crewRole] = crewRoleIdsOf(guildSettings.current());
        const refusing = {
            id: '100000000000000003',
            roles: {
                cache: new Map([[crewRole, {}]]),
                remove: async () => {
                    throw new Error('Missing Permissions');
                },
            },
            send: async () => {},
        };
        const broken = {
            id: '100000000000000004',
            roles: {
                cache: {
                    keys: () => {
                        throw new Error('cache gone');
                    },
                },
            },
        };
        members = new Map([
            [refusing.id, refusing],
            [broken.id, broken],
        ]);
        const results = [];
        service.announceLate = async ({ removeRoles }) => {
            results.push(await removeRoles(notice('3', 3)), await removeRoles(notice('4', 3)));
            return { done: 0, skipped: 0, failed: 2, finished: true };
        };
        const tally = await scheduler.runScheduler(clientWith(), GUILD);
        assert.deepEqual(results, [false, false]);
        assert.deepEqual([tally.notices, tally.roleRemovals], [{ sent: 0, failed: 0 }, { failed: 2 }]);
        assert.deepEqual(
            logs.lines
                .filter(({ event }) => event.startsWith('demotion') || event === 'scheduler.demotion_failed')
                .map(({ event, taskId, memberId }) => [event, taskId ?? memberId]),
            [
                ['demotion.failed', refusing.id],
                ['scheduler.demotion_failed', '4'],
            ],
        );
    });

    test('a step that loses the lease stops the steps after it', async (t) => {
        captureLogs(t);
        const called = [];
        service.sendReminders = async () => {
            called.push('reminders');
            return { done: 0, skipped: 0, failed: 0, finished: false };
        };
        const none = { done: 0, skipped: 0, failed: 0, finished: true };
        for (const name of ['strikeOverdue', 'announceLate']) {
            service[name] = async () => called.push(name) && none;
        }
        const tally = await scheduler.runScheduler(clientWith(), GUILD);
        assert.deepEqual([called, tally.finished], [['reminders'], false]);
        service.sendReminders = async () => ({ done: 0, skipped: 0, failed: 0, finished: true });
        service.strikeOverdue = async () => ({ done: 0, skipped: 0, failed: 0, finished: false });
        called.length = 0;
        assert.equal((await scheduler.runScheduler(clientWith(), GUILD)).finished, false);
        assert.deepEqual(called, []);
        service.sendReminders = async () => {
            called.push('reminders');
            return { done: 0, skipped: 0, failed: 0, finished: true };
        };
        service.closeUnanswered = async () => false;
        assert.equal((await scheduler.runScheduler(clientWith(), GUILD)).finished, false);
        assert.deepEqual(called, []);
        service.excuseDeboarded = async () => false;
        service.closeUnanswered = async () => {
            called.push('unanswered');
            return true;
        };
        assert.equal((await scheduler.runScheduler(clientWith(), GUILD)).finished, false);
        assert.deepEqual(called, []);
    });
});

describe('startScheduler', () => {
    test('runs at once, then every hour; a failed run is logged and the next one still runs', async (t) => {
        const logs = captureLogs(t);
        t.mock.timers.enable({ apis: ['setInterval'] });
        let clock = NOW;
        const running = await scheduler.startScheduler(clientWith(), GUILD, () => clock);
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
        const running = await scheduler.startScheduler(clientWith(), GUILD);
        let release;
        service.sendReminders = () =>
            new Promise((resolve) => {
                release = () => resolve({ done: 0, skipped: 0, failed: 0, finished: true });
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
        const running = await scheduler.startScheduler(clientWith(), GUILD);
        assert.ok(Math.abs(running.lastRunAt() - Date.now()) < 5000);
        await running.stop();
    });
});
