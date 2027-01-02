import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createReminderService } from '../../Services/reminderService.ts';
import { fakeAudit } from '../support/audit.js';
import { at, clock, fakes, task, member } from './fakes.js';
import { REMINDER_THRESHOLDS } from '../../Config/roleTable.ts';
import { DAY, HOUR } from '../../Utils/domain/durations.ts';
import { limits } from '../support/limits.js';

describe('reminders', () => {
    const dated = (id, left, extra = {}) =>
        task(id, { memberId: 'm1', assignedAt: at(-10 * DAY), durationMs: 14 * DAY, deadline: at(left), ...extra });
    const owned = (id, memberId, extra = {}) => task(id, { memberId, ...extra });
    const service = (
        { pages = {}, results = {}, open = {}, waiting = [], remindable = [], postponed = () => true } = {},
        found = [member()],
    ) => {
        const calls = [];
        const scan = (name) =>
            async function* (...args) {
                calls.push([name, ...args]);
                for (const page of pages[name] ?? []) yield page;
            };
        const record =
            (name, answer) =>
            async (...args) => {
                calls.push([name, ...args]);
                return answer?.(...args);
            };
        const due = new Map(remindable.map((found) => [found.id, found]));
        const tasks = {
            dueReminders: async function* (...args) {
                calls.push(['dueReminders', ...args]);
                for (const page of pages.dueReminders ?? []) yield page.map((id) => ({ task: due.get(id) }));
            },
            remindable: record('remindable', (ids) => remindable.filter((one) => ids.includes(one.discordUserId))),
            postpone: record('postpone', postponed),
            overdue: scan('overdue'),
            lateNotices: scan('lateNotices'),
            excuseOpen: record('excuseOpen', (id) => open[id]),
            markReminderSent: record('markReminderSent'),
            markLateNoticePosted: record('markLateNoticePosted'),
            clearLateNotice: record('clearLateNotice'),
            markLateAndStrike: record('markLateAndStrike', (id) => results[id] ?? { outcome: 'late', change: null }),
        };
        const members = fakes({
            findByIds: (ids) => found.filter(({ id }) => ids.includes(id)),
            findByDiscordId: (id) => found.find(({ discordId }) => discordId === id) ?? null,
            listDeboardedWithOpenTasks: () => Object.keys(open),
        });
        const requests = fakes({
            closeForTasks: [],
            waitingFor: (ids) => waiting.filter(({ taskId }) => ids.includes(taskId)),
        });
        const audit = fakeAudit();
        return {
            calls,
            lookups: members.calls,
            entries: audit.entries,
            closed: requests.calls,
            ...createReminderService({
                tasks,
                requests: requests.port,
                members: members.port,
                thresholds: () => REMINDER_THRESHOLDS,
                limits,
                audit,
                clock,
            }),
        };
    };
    const recorder = (delivered = () => true, removable = () => true) => {
        const events = [];
        return {
            events,
            send: async ({ reminderType, reminders }) => {
                const ids = reminders.map(({ task: sent }) => sent.id).join('+');
                events.push(['send', ids, reminderType]);
                return delivered(ids);
            },
            announce: async ({ task: sent, strikes }) => {
                events.push(['announce', sent.id, strikes]);
                return delivered(sent.id);
            },
            removeRoles: async ({ task: sent, posted }) => {
                events.push(['removeRoles', sent.id, posted]);
                return removable(sent.id);
            },
            struck: (struck, strikes) => {
                events.push(['struck', struck.id, strikes]);
            },
            skip: (skipped, reason) => {
                events.push(['skip', skipped.id, reason]);
            },
        };
    };
    const notice = (id, strikes, posted = false) => ({ task: owned(id, 'm1'), strikes, added: true, posted });
    const counting = (answers) => {
        let checks = 0;
        return {
            keepGoing: async () => answers[checks++] ?? true,
            checks: () => checks,
        };
    };

    describe('excusing the tasks of deboarded members', () => {
        const open = { 1: [task('a'), task('b')], 2: [task('c', { discordUserId: '2' })] };
        const deboarded = (discordId) => member({ id: `m${discordId}`, discordId, isDeboarded: true });

        test('excuses every open task and records each one', async () => {
            const run = service({ open }, [deboarded('1'), deboarded('2')]);
            const excused = [];
            assert.equal(await run.excuseDeboarded((closed) => excused.push(closed.id)), true);
            assert.deepEqual(excused, ['a', 'b', 'c']);
            assert.deepEqual(run.closed, [
                ['closeForTasks', ['a', 'b']],
                ['closeForTasks', ['c']],
            ]);
            assert.deepEqual(
                run.entries.map(({ action, target, reason }) => [action, target.discordId, target.taskId, reason]),
                [
                    ['task.excused', '1', 'a', 'Member deboarded'],
                    ['task.excused', '1', 'b', 'Member deboarded'],
                    ['task.excused', '2', 'c', 'Member deboarded'],
                ],
            );
        });

        test('leaves someone who came back, or is gone, alone', async () => {
            const run = service({ open }, [member()]);
            const excused = [];
            assert.equal(await run.excuseDeboarded((closed) => excused.push(closed.id)), true);
            assert.deepEqual([excused, run.calls, run.entries], [[], [], []]);
        });

        test('stops when the lease is lost', async () => {
            const run = service({ open }, [deboarded('1'), deboarded('2')]);
            const excused = [];
            const lease = counting([false]);
            assert.equal(await run.excuseDeboarded((closed) => excused.push(closed.id), lease.keepGoing), false);
            assert.deepEqual(excused, ['a', 'b']);
        });
    });

    test('reads each member once, sends their groups, and saves only what was delivered', async () => {
        const open = [
            dated('held', HOUR, { finalReminderSent: false }),
            dated('later', 20 * DAY),
            dated('a', 20 * HOUR),
            dated('b', 30 * HOUR),
            dated('far', 3 * DAY),
            dated('quiet', HOUR, { discordUserId: '2', memberId: 'm2' }),
            dated('lost', HOUR, { discordUserId: '3', memberId: 'gone' }),
        ];
        const run = service(
            {
                pages: {
                    dueReminders: [
                        ['held', 'quiet', 'a'],
                        ['far', 'lost'],
                    ],
                },
                remindable: open,
                waiting: [
                    { taskId: 'held', requestedAt: at(0) },
                    { taskId: 'later', requestedAt: at(0) },
                ],
            },
            [member(), member({ id: 'm2', isOnHiatus: true })],
        );
        const handlers = recorder((id) => id !== 'far');
        const lease = counting([]);
        assert.deepEqual(await run.sendReminders(handlers, lease.keepGoing), {
            done: 3,
            skipped: 2,
            failed: 1,
            finished: true,
        });
        assert.deepEqual(handlers.events, [
            ['skip', 'held', 'review'],
            ['send', 'a+b', 'final'],
            ['send', 'far', 'first'],
            ['skip', 'quiet', 'hiatus'],
            ['send', 'lost', 'final'],
        ]);
        const until = at(7 * DAY + 12 * HOUR);
        assert.deepEqual(run.calls, [
            ['dueReminders', REMINDER_THRESHOLDS],
            ['remindable', ['1', '2'], until],
            ['markReminderSent', 'a', 'final', at(20 * HOUR)],
            ['markReminderSent', 'b', 'final', at(30 * HOUR)],
            ['remindable', ['3'], until],
            ['postpone', 'lost', { from: at(HOUR), to: at(DAY) }],
        ]);
        assert.equal(lease.checks(), 2);
    });

    test('records a deadline it moved, unless somebody changed it in the meantime', async () => {
        const open = [dated('a', -DAY), dated('b', -HOUR)];
        const run = service({
            pages: { dueReminders: [['a']] },
            remindable: open,
            postponed: (id) => id === 'a',
        });
        assert.equal((await run.sendReminders(recorder())).done, 2);
        assert.deepEqual(run.entries, [
            {
                action: 'task.postponed',
                target: { discordId: '1', taskId: 'a', taskTitle: 'skit' },
                reason: 'The final reminder went out late',
                change: { deadline: { from: at(-DAY), to: at(DAY) } },
            },
        ]);
    });

    test('stops after the page on which the lease was lost', async () => {
        const run = service({
            pages: { dueReminders: [['a'], ['b']] },
            remindable: [dated('a', 20 * HOUR), dated('b', 20 * HOUR, { discordUserId: '2' })],
        });
        const handlers = recorder();
        const lease = counting([false]);
        assert.deepEqual(await run.sendReminders(handlers, lease.keepGoing), {
            done: 1,
            skipped: 0,
            failed: 0,
            finished: false,
        });
        assert.deepEqual(handlers.events, [['send', 'a', 'final']]);
    });

    test('runs to the end when no lease check is given', async () => {
        const run = service({ pages: { dueReminders: [['a']] }, remindable: [dated('a', HOUR)] });
        assert.equal((await run.sendReminders(recorder())).finished, true);
        assert.equal((await run.strikeOverdue(recorder())).finished, true);
        assert.equal((await run.announceLate(recorder())).finished, true);
    });

    test('strikes overdue tasks and says why the others were skipped', async () => {
        const overdue = [
            owned('hiatus', 'm2'),
            owned('held', 'm1'),
            owned('asked late', 'm1'),
            owned('orphan', 'gone'),
            owned('changed', 'm1'),
            owned('missing', 'm1'),
            owned('late', 'm1'),
            owned('capped', 'm1'),
        ];
        const { deadline } = overdue[0];
        const waiting = [
            { taskId: 'held', requestedAt: new Date(deadline.getTime() - 1) },
            { taskId: 'asked late', requestedAt: deadline },
        ];
        const results = {
            'asked late': { outcome: 'skipped' },
            changed: { outcome: 'skipped' },
            missing: { outcome: 'late', change: null },
            late: { outcome: 'late', change: { from: 1, to: 2 } },
            capped: { outcome: 'late', change: { from: 3, to: 3 } },
        };
        const run = service({ pages: { overdue: [overdue] }, results, waiting }, [
            member(),
            member({ id: 'm2', isOnHiatus: true }),
        ]);
        const handlers = recorder();
        const lease = counting([false]);
        assert.deepEqual(await run.strikeOverdue(handlers, lease.keepGoing), {
            done: 2,
            skipped: 6,
            failed: 0,
            finished: false,
        });
        assert.deepEqual(handlers.events, [
            ['skip', 'hiatus', 'hiatus'],
            ['skip', 'held', 'review'],
            ['skip', 'asked late', 'changed'],
            ['skip', 'orphan', 'orphaned'],
            ['skip', 'changed', 'changed'],
            ['skip', 'missing', 'noMemberRecord'],
            ['struck', 'late', 2],
            ['struck', 'capped', 3],
        ]);
        assert.deepEqual(
            run.calls.filter(([name]) => name === 'markLateAndStrike').map(([, id]) => id),
            ['asked late', 'changed', 'missing', 'late', 'capped'],
        );
        assert.deepEqual(run.lookups, [['findByIds', ['m2', 'm1', 'gone']]]);
        assert.deepEqual(run.entries, [
            {
                action: 'strike.added',
                target: { discordId: '1', taskId: 'late', taskTitle: 'skit' },
                reason: 'Missed the deadline',
                change: { strikes: { from: 1, to: 2 } },
            },
        ]);
    });

    test('clears a late notice only once it was announced', async () => {
        const run = service({
            pages: {
                lateNotices: [[notice('a', 1), notice('b', 3)], [notice('c', 2)]],
            },
        });
        const handlers = recorder((id) => id !== 'b');
        const lease = counting([true, false]);
        assert.deepEqual(await run.announceLate(handlers, lease.keepGoing), {
            done: 2,
            skipped: 0,
            failed: 1,
            finished: false,
        });
        assert.deepEqual(handlers.events, [
            ['announce', 'a', 1],
            ['announce', 'b', 3],
            ['announce', 'c', 2],
        ]);
        assert.deepEqual(run.calls, [['lateNotices'], ['clearLateNotice', 'a'], ['clearLateNotice', 'c']]);
    });

    test('posts a notice once and tries the roles again until they are gone', async () => {
        const atLimit = [member({ strikes: 3 })];
        const failing = service({ pages: { lateNotices: [[notice('a', 3)]] } }, atLimit);
        const first = recorder(undefined, () => false);
        assert.deepEqual(await failing.announceLate(first), { done: 0, skipped: 0, failed: 1, finished: true });
        assert.deepEqual(first.events, [
            ['announce', 'a', 3],
            ['removeRoles', 'a', false],
        ]);
        assert.deepEqual(failing.calls, [['lateNotices'], ['markLateNoticePosted', 'a']]);
        const again = service({ pages: { lateNotices: [[notice('a', 3, true)]] } }, atLimit);
        const second = recorder();
        assert.deepEqual(await again.announceLate(second), { done: 1, skipped: 0, failed: 0, finished: true });
        assert.deepEqual(second.events, [['removeRoles', 'a', true]]);
        assert.deepEqual(again.calls, [['lateNotices'], ['clearLateNotice', 'a']]);
    });

    test('leaves the roles alone when the member is no longer at the limit, or has no record', async () => {
        for (const found of [[member({ strikes: 2 })], []]) {
            const run = service({ pages: { lateNotices: [[notice('a', 3, true)]] } }, found);
            const handlers = recorder();
            assert.equal((await run.announceLate(handlers)).done, 1);
            assert.deepEqual(handlers.events, []);
            assert.deepEqual(run.calls, [['lateNotices'], ['clearLateNotice', 'a']]);
        }
    });

    test('leaves the roles to the notice that reached the limit', async () => {
        const run = service({ pages: { lateNotices: [[notice('a', 2)]] } }, [member({ strikes: 3 })]);
        const handlers = recorder();
        await run.announceLate(handlers);
        assert.deepEqual(handlers.events, [['announce', 'a', 2]]);
    });
});
