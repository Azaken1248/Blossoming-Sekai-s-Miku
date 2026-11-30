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
    const service = (answers, found = member()) => {
        const tasks = fakes(answers);
        const members = fakes({
            findByDiscordId: (discordId) => (typeof found === 'function' ? found(discordId) : found),
        });
        const audit = fakeAudit();
        return {
            calls: tasks.calls,
            lookups: members.calls,
            entries: audit.entries,
            ...createReminderService({ tasks: tasks.port, members: members.port, thresholds: THRESHOLDS, audit }),
        };
    };
    const recorder = () => {
        const events = [];
        return {
            events,
            send: async (sent, type) => {
                events.push(['send', sent.id, type]);
            },
            struck: async (struck, strikes) => {
                events.push(['struck', struck.id, strikes]);
            },
            skip: (skipped, reason) => {
                events.push(['skip', skipped.id, reason]);
            },
        };
    };

    test('lists pending tasks', async () => {
        const run = service({ listPending: [task('a')] });
        assert.deepEqual(await run.pending(), [task('a')]);
    });

    test('sends each due reminder, then marks it sent, skipping members on hiatus', async () => {
        const due = [
            { task: task('a', { discordUserId: '1' }), reminderType: 'first' },
            { task: task('b', { discordUserId: '2' }), reminderType: 'final' },
            { task: task('c', { discordUserId: '3' }), reminderType: 'final' },
        ];
        const run = service({ listDueReminders: due, markReminderSent: undefined }, (discordId) =>
            discordId === '2' ? member({ isOnHiatus: true }) : discordId === '3' ? null : member(),
        );
        const handlers = recorder();
        assert.deepEqual(await run.sendReminders(handlers), { done: 2, skipped: 1 });
        assert.deepEqual(handlers.events, [
            ['send', 'a', 'first'],
            ['skip', 'b', undefined],
            ['send', 'c', 'final'],
        ]);
        assert.deepEqual(run.calls, [
            ['listDueReminders', THRESHOLDS],
            ['markReminderSent', 'a', 'first'],
            ['markReminderSent', 'c', 'final'],
        ]);
    });

    test('does not mark a reminder whose message failed', async () => {
        const run = service({
            listDueReminders: [{ task: task('a'), reminderType: 'first' }],
            markReminderSent: undefined,
        });
        await assert.rejects(run.sendReminders({ send: () => Promise.reject(new Error('down')), skip: () => {} }));
        assert.deepEqual(run.calls, [['listDueReminders', THRESHOLDS]]);
    });

    test('strikes overdue tasks and says why the others were skipped', async () => {
        const owned = { member: member() };
        const overdue = [
            task('hiatus', { discordUserId: '2', ...owned }),
            task('orphan', { member: null }),
            task('changed', owned),
            task('missing', owned),
            task('late', owned),
        ];
        const results = { changed: { outcome: 'skipped' }, missing: { outcome: 'late', strikes: null } };
        const run = service(
            { listOverdue: overdue, markLateAndStrike: (id) => results[id] ?? { outcome: 'late', strikes: 2 } },
            (discordId) => member({ isOnHiatus: discordId === '2' }),
        );
        const handlers = recorder();
        assert.deepEqual(await run.strikeOverdue(handlers), { done: 1, skipped: 4 });
        assert.deepEqual(handlers.events, [
            ['skip', 'hiatus', 'hiatus'],
            ['skip', 'orphan', 'orphaned'],
            ['skip', 'changed', 'changed'],
            ['skip', 'missing', 'noMemberRecord'],
            ['struck', 'late', 2],
        ]);
        assert.deepEqual(
            run.calls.filter(([name]) => name === 'markLateAndStrike').map(([, id]) => id),
            ['changed', 'missing', 'late'],
        );
        assert.deepEqual(run.entries, [
            {
                action: 'strike.added',
                target: { discordId: '1', taskId: 'late', taskTitle: 'skit' },
                reason: 'Missed the deadline',
                change: { strikes: { from: 1, to: 2 } },
            },
        ]);
    });

    test('strikes a member who has no record lookup as not on hiatus', async () => {
        const run = service(
            { listOverdue: [task('a', { member: member() })], markLateAndStrike: { outcome: 'late', strikes: 0 } },
            null,
        );
        const handlers = recorder();
        assert.deepEqual(await run.strikeOverdue(handlers), { done: 1, skipped: 0 });
        assert.deepEqual(handlers.events, [['struck', 'a', 0]]);
        assert.deepEqual(run.entries, []);
    });

    test('records nothing when the strike count could not move', async () => {
        const run = service({
            listOverdue: [task('a', { member: member() })],
            markLateAndStrike: { outcome: 'late', strikes: 1 },
        });
        await run.strikeOverdue(recorder());
        assert.deepEqual(run.entries, []);
    });
});
