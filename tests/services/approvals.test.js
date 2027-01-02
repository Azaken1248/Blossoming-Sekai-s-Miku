import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createApprovalService } from '../../Services/approvalService.ts';
import { DAY, WEEK } from '../../Utils/domain/durations.ts';
import { DomainError } from '../../Utils/domain/errors.ts';
import { ConfigError } from '../../Utils/domain/extensions.ts';
import { fakeAudit } from '../support/audit.js';
import { at, RULES, fakes, task, member, refuses } from './fakes.js';

describe('approvals', () => {
    const service = (answers, { before = member(), stored = null, latest = null, decide = (id) => ({ id }) } = {}) => {
        const tasks = fakes(answers);
        const members = fakes({ findByDiscordId: before });
        const audit = fakeAudit();
        const requests = fakes({ find: stored, latestFor: latest, decide });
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

    const asked = (found = task('a')) => ({ task: found, request: { id: 'r1', taskId: 'a', requestedAt: at(0) } });

    test('finds a request by its id, with its task', async () => {
        const stored = { id: 'r1', taskId: 'a' };
        const run = service({ findById: task('a') }, { stored });
        assert.deepEqual(await run.find('submission', 'r1'), { task: task('a'), request: stored });
        assert.deepEqual([run.calls, run.decided], [[['findById', 'a']], [['find', 'submission', 'r1']]]);
    });

    test('finds the newest request of a task by the task id older cards carry', async () => {
        const latest = { id: 'r2', taskId: 'a' };
        const run = service({ findById: task('a') }, { latest });
        assert.deepEqual(await run.find('extension', 'a'), { task: task('a'), request: latest });
        assert.deepEqual(run.decided, [
            ['find', 'extension', 'a'],
            ['latestFor', 'extension', task('a')],
        ]);
        const gone = service({ findById: null }, { latest });
        assert.deepEqual(await gone.find('extension', 'a'), { task: null, request: null });
    });

    test('decides nothing twice', async () => {
        const run = service({ completeAndForgive: { strikes: 0 }, extend: task('a') }, { decide: null });
        await refuses(run.approveSubmission(asked(), '9'), 'REQUEST_DECIDED');
        await refuses(run.approveExtension(asked(), '9'), 'REQUEST_DECIDED');
        await refuses(run.deny('submission', asked(), '9'), 'REQUEST_DECIDED');
        assert.deepEqual([run.calls, run.entries], [[], []]);
    });

    test('decides a task whose request was never stored', async () => {
        const run = service({ completeAndForgive: { strikes: 1 } });
        assert.deepEqual(await run.approveSubmission({ task: task('a'), request: null }, '9'), {
            strikes: 1,
            forgiven: false,
        });
        assert.deepEqual(run.decided, []);
    });

    test('refuses to deny a task that is finished', async () => {
        const run = service({});
        await refuses(run.deny('submission', asked(task('a', { status: 'COMPLETED' })), '9'), 'TASK_RESOLVED');
        assert.deepEqual(run.entries, []);
    });

    test('completes a submission, reports the strikes left, and records the approval', async () => {
        const run = service({ completeAndForgive: { task: task('a'), strikes: 1 } });
        assert.deepEqual(await run.approveSubmission(asked(), '9'), { strikes: 1, forgiven: false });
        assert.deepEqual(run.calls, [['completeAndForgive', 'a']]);
        assert.deepEqual(run.decided, [['decide', 'r1', 'approve', '9']]);
        assert.deepEqual(run.entries, [{ action: 'submission.approved', target }]);
    });

    test('records a forgiven strike, but not for a member with no record', async () => {
        const forgiven = service({ completeAndForgive: { task: task('a'), strikes: 0 } });
        assert.deepEqual(await forgiven.approveSubmission(asked(), '9'), { strikes: 0, forgiven: true });
        assert.deepEqual(forgiven.entries, [
            { action: 'submission.approved', target },
            { action: 'strike.forgiven', target, change: { strikes: { from: 1, to: 0 } } },
        ]);
        const unknown = service({ completeAndForgive: { task: task('a'), strikes: 0 } }, { before: null });
        assert.deepEqual(await unknown.approveSubmission(asked(), '9'), { strikes: 0, forgiven: false });
        assert.deepEqual(unknown.entries, [{ action: 'submission.approved', target }]);
    });

    test('records denied submissions and extensions', async () => {
        const run = service({ resumeAfterReview: null });
        assert.deepEqual(await run.deny('submission', asked(), '9'), { newDeadline: null });
        await run.deny('extension', asked(task('a', { status: 'LATE' })), '8');
        assert.deepEqual(run.calls, [
            ['resumeAfterReview', 'a', at(0)],
            ['resumeAfterReview', 'a', at(0)],
        ]);
        assert.deepEqual(run.decided, [
            ['decide', 'r1', 'deny', '9'],
            ['decide', 'r1', 'deny', '8'],
        ]);
        assert.deepEqual(run.entries, [
            { action: 'submission.denied', target },
            { action: 'extension.denied', target },
        ]);
    });

    test('a denial that gives time back says so and records it', async () => {
        const move = { from: at(0), to: at(2 * DAY) };
        const run = service({ resumeAfterReview: move });
        assert.deepEqual(await run.deny('submission', asked(), '9'), { newDeadline: at(2 * DAY) });
        assert.deepEqual(run.entries, [{ action: 'submission.denied', target, change: { deadline: move } }]);
        const neverStored = service({});
        assert.deepEqual(await neverStored.deny('extension', { task: task('a'), request: null }, '9'), {
            newDeadline: null,
        });
        assert.deepEqual(neverStored.entries, [{ action: 'extension.denied', target }]);
    });

    test('refuses a submission that was already resolved', async () => {
        const run = service({ completeAndForgive: null });
        await refuses(run.approveSubmission(asked(), '9'), 'TASK_RESOLVED');
        assert.deepEqual(run.entries, []);
    });

    test('extends by the role window, only if the task is as the approver saw it, and returns the new deadline', async () => {
        const run = service({ extend: task('a', { deadline: at(WEEK) }) });
        const seen = task('a', { deadline: at(0) });
        assert.deepEqual(await run.approveExtension(asked(seen), '9'), { extensionMs: WEEK, deadline: at(WEEK) });
        assert.deepEqual(run.calls, [['extend', 'a', WEEK, seen]]);
        assert.deepEqual(run.decided, [['decide', 'r1', 'approve', '9']]);
        assert.deepEqual(run.entries, [
            { action: 'extension.approved', target, change: { deadline: { from: at(0), to: at(WEEK) } } },
        ]);
    });

    test('records nothing when the store refuses the length', async () => {
        const run = service({ extend: () => Promise.reject(new Error('INVALID_EXTENSION')) });
        await assert.rejects(
            run.approveExtension(asked(task('a', { roleCategoryId: 'editor' })), '9'),
            /INVALID_EXTENSION/,
        );
        assert.deepEqual(run.entries, []);
        assert.deepEqual(
            run.calls.map(([name, id, length]) => [name, id, length]),
            [['extend', 'a', DAY]],
        );
    });

    test('lets a missing role rule through as a configuration error', async () => {
        const run = service({ extend: task('a') });
        await assert.rejects(run.approveExtension(asked(task('a', { roleCategoryId: 'gone' }))), ConfigError);
        assert.deepEqual(run.calls, []);
    });

    test('lets store refusals through', async () => {
        const run = service({ extend: () => Promise.reject(new DomainError('TASK_CHANGED')) });
        await refuses(run.approveExtension(asked()), 'TASK_CHANGED');
    });
});
