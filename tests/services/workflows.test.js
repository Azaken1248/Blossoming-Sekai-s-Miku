import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createApprovalService } from '../../Services/approvalService.ts';
import { createReminderService } from '../../Services/reminderService.ts';
import { WEEK } from '../../Utils/domain/durations.ts';
import { DomainError } from '../../Utils/domain/errors.ts';
import { ConfigError } from '../../Utils/domain/extensions.ts';
import { fakeAudit } from '../support/audit.js';
import { at, RULES, fakes, task, member, refuses } from './fakes.js';

describe('approvals', () => {
    const service = (answers, before = member()) => {
        const tasks = fakes(answers);
        const members = fakes({ findByDiscordId: before });
        const audit = fakeAudit();
        const requests = fakes({ decide: null });
        return {
            calls: tasks.calls,
            decided: requests.calls,
            entries: audit.entries,
            ...createApprovalService({
                tasks: tasks.port,
                members: members.port,
                rules: () => RULES,
                audit,
                requests: requests.port,
            }),
        };
    };
    const target = { discordId: '1', taskId: 'a', taskTitle: 'skit' };

    test('finds the task a button points at', async () => {
        const found = task('a');
        const run = service({ findById: found });
        assert.equal(await run.find('a'), found);
        assert.deepEqual(run.calls, [['findById', 'a']]);
    });

    test('completes a submission, reports the strikes left, and records the approval', async () => {
        const run = service({ completeAndForgive: { task: task('a'), strikes: 1 } });
        assert.deepEqual(await run.approveSubmission(task('a'), '9'), { strikes: 1 });
        assert.deepEqual(run.calls, [['completeAndForgive', 'a']]);
        assert.deepEqual(run.decided, [['decide', 'submission', 'a', 'approve', '9']]);
        assert.deepEqual(run.entries, [{ action: 'submission.approved', target }]);
    });

    test('records a forgiven strike, but not for a member with no record', async () => {
        const forgiven = service({ completeAndForgive: { task: task('a'), strikes: 0 } });
        await forgiven.approveSubmission(task('a'), '9');
        assert.deepEqual(forgiven.entries, [
            { action: 'submission.approved', target },
            { action: 'strike.forgiven', target, change: { strikes: { from: 1, to: 0 } } },
        ]);
        const unknown = service({ completeAndForgive: { task: task('a'), strikes: 0 } }, null);
        await unknown.approveSubmission(task('a'), '9');
        assert.deepEqual(unknown.entries, [{ action: 'submission.approved', target }]);
    });

    test('records denied submissions and extensions', async () => {
        const run = service({});
        await run.denySubmission(task('a'), '9');
        await run.denyExtension(task('a'), '8');
        assert.deepEqual(run.decided, [
            ['decide', 'submission', 'a', 'deny', '9'],
            ['decide', 'extension', 'a', 'deny', '8'],
        ]);
        assert.deepEqual(run.entries, [
            { action: 'submission.denied', target },
            { action: 'extension.denied', target },
        ]);
    });

    test('refuses a submission that was already resolved', async () => {
        const run = service({ completeAndForgive: null });
        await refuses(run.approveSubmission(task('a'), '9'), 'TASK_RESOLVED');
        assert.deepEqual(run.decided, []);
    });

    test('extends by the role window, only if the task is as the approver saw it, and returns the new deadline', async () => {
        const run = service({ extend: task('a', { deadline: at(WEEK) }) });
        const seen = task('a', { deadline: at(0) });
        assert.deepEqual(await run.approveExtension(seen, '9'), { extensionMs: WEEK, deadline: at(WEEK) });
        assert.deepEqual(run.calls, [['extend', 'a', WEEK, seen]]);
        assert.deepEqual(run.decided, [['decide', 'extension', 'a', 'approve', '9']]);
        assert.deepEqual(run.entries, [
            { action: 'extension.approved', target, change: { deadline: { from: at(0), to: at(WEEK) } } },
        ]);
    });

    test('hands a role with no window to the store as not a number, which the store rejects', async () => {
        const run = service({ extend: () => Promise.reject(new Error('INVALID_EXTENSION')) });
        await assert.rejects(run.approveExtension(task('a', { roleCategoryId: 'bare' }), '9'), /INVALID_EXTENSION/);
        assert.deepEqual(run.decided, []);
        assert.equal(run.calls.length, 1);
        assert.ok(Number.isNaN(run.calls[0][2]));
    });

    test('lets a missing role rule through as a configuration error', async () => {
        const run = service({ extend: task('a') });
        await assert.rejects(run.approveExtension(task('a', { roleCategoryId: 'gone' })), ConfigError);
        assert.deepEqual(run.calls, []);
    });

    test('lets store refusals through', async () => {
        const run = service({ extend: () => Promise.reject(new DomainError('TASK_CHANGED')) });
        await refuses(run.approveExtension(task('a')), 'TASK_CHANGED');
    });
});

describe('reminders', () => {
    const THRESHOLDS = { SHORT_TASK: {} };
    const owned = (id, memberId, extra = {}) => task(id, { memberId, ...extra });
    const service = ({ pages = {}, results = {}, open = {} } = {}, found = [member()]) => {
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
        const tasks = {
            dueReminders: scan('dueReminders'),
            overdue: scan('overdue'),
            lateNotices: scan('lateNotices'),
            excuseOpen: record('excuseOpen', (id) => open[id]),
            markReminderSent: record('markReminderSent'),
            clearLateNotice: record('clearLateNotice'),
            markLateAndStrike: record('markLateAndStrike', (id) => results[id] ?? { outcome: 'late', change: null }),
        };
        const members = fakes({
            findByIds: (ids) => found.filter(({ id }) => ids.includes(id)),
            findByDiscordId: (id) => found.find(({ discordId }) => discordId === id) ?? null,
            listDeboardedWithOpenTasks: () => Object.keys(open),
        });
        const audit = fakeAudit();
        return {
            calls,
            lookups: members.calls,
            entries: audit.entries,
            ...createReminderService({ tasks, members: members.port, thresholds: THRESHOLDS, audit }),
        };
    };
    const recorder = (delivered = () => true) => {
        const events = [];
        return {
            events,
            send: async (sent, type) => {
                events.push(['send', sent.id, type]);
                return delivered(sent.id);
            },
            announce: async (sent, strikes) => {
                events.push(['announce', sent.id, strikes]);
                return delivered(sent.id);
            },
            struck: (struck, strikes) => {
                events.push(['struck', struck.id, strikes]);
            },
            skip: (skipped, reason) => {
                events.push(['skip', skipped.id, reason]);
            },
        };
    };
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

    test('sends due reminders page by page, marking only those delivered and skipping members on hiatus', async () => {
        const run = service(
            {
                pages: {
                    dueReminders: [
                        [
                            { task: owned('a', 'm1'), reminderType: 'first' },
                            { task: owned('b', 'm2'), reminderType: 'final' },
                            { task: owned('c', 'm1'), reminderType: 'final' },
                        ],
                        [{ task: owned('d', 'gone'), reminderType: 'first' }],
                    ],
                },
            },
            [member(), member({ id: 'm2', isOnHiatus: true })],
        );
        const handlers = recorder((id) => id !== 'c');
        const lease = counting([]);
        assert.deepEqual(await run.sendReminders(handlers, lease.keepGoing), {
            done: 2,
            skipped: 1,
            failed: 1,
            finished: true,
        });
        assert.deepEqual(handlers.events, [
            ['send', 'a', 'first'],
            ['skip', 'b', undefined],
            ['send', 'c', 'final'],
            ['send', 'd', 'first'],
        ]);
        assert.deepEqual(run.calls, [
            ['dueReminders', THRESHOLDS],
            ['markReminderSent', 'a', 'first'],
            ['markReminderSent', 'd', 'first'],
        ]);
        assert.deepEqual(run.lookups, [
            ['findByIds', ['m1', 'm2']],
            ['findByIds', ['gone']],
        ]);
        assert.equal(lease.checks(), 2);
    });

    test('stops after the page on which the lease was lost', async () => {
        const page = (id) => [{ task: owned(id, 'm1'), reminderType: 'first' }];
        const run = service({ pages: { dueReminders: [page('a'), page('b')] } });
        const handlers = recorder();
        const lease = counting([false]);
        assert.deepEqual(await run.sendReminders(handlers, lease.keepGoing), {
            done: 1,
            skipped: 0,
            failed: 0,
            finished: false,
        });
        assert.deepEqual(handlers.events, [['send', 'a', 'first']]);
    });

    test('runs to the end when no lease check is given', async () => {
        const run = service({ pages: { dueReminders: [[{ task: owned('a', 'm1'), reminderType: 'first' }]] } });
        assert.equal((await run.sendReminders(recorder())).finished, true);
        assert.equal((await run.strikeOverdue(recorder())).finished, true);
        assert.equal((await run.announceLate(recorder())).finished, true);
    });

    test('strikes overdue tasks and says why the others were skipped', async () => {
        const overdue = [
            owned('hiatus', 'm2'),
            owned('orphan', 'gone'),
            owned('changed', 'm1'),
            owned('missing', 'm1'),
            owned('late', 'm1'),
            owned('capped', 'm1'),
        ];
        const results = {
            changed: { outcome: 'skipped' },
            missing: { outcome: 'late', change: null },
            late: { outcome: 'late', change: { from: 1, to: 2 } },
            capped: { outcome: 'late', change: { from: 3, to: 3 } },
        };
        const run = service({ pages: { overdue: [overdue] }, results }, [
            member(),
            member({ id: 'm2', isOnHiatus: true }),
        ]);
        const handlers = recorder();
        const lease = counting([false]);
        assert.deepEqual(await run.strikeOverdue(handlers, lease.keepGoing), {
            done: 2,
            skipped: 4,
            failed: 0,
            finished: false,
        });
        assert.deepEqual(handlers.events, [
            ['skip', 'hiatus', 'hiatus'],
            ['skip', 'orphan', 'orphaned'],
            ['skip', 'changed', 'changed'],
            ['skip', 'missing', 'noMemberRecord'],
            ['struck', 'late', 2],
            ['struck', 'capped', 3],
        ]);
        assert.deepEqual(
            run.calls.filter(([name]) => name === 'markLateAndStrike').map(([, id]) => id),
            ['changed', 'missing', 'late', 'capped'],
        );
        assert.deepEqual(run.lookups, [['findByIds', ['m2', 'gone', 'm1']]]);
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
                lateNotices: [
                    [
                        { task: owned('a', 'm1'), strikes: 1 },
                        { task: owned('b', 'm1'), strikes: 3 },
                    ],
                    [{ task: owned('c', 'm1'), strikes: 2 }],
                ],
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
        assert.deepEqual(run.lookups, []);
    });
});
