import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createReviewService } from '../../Services/reviewService.ts';
import { settleBeforeAsking } from '../../Services/unansweredRequests.ts';
import { DAY } from '../../Utils/domain/durations.ts';
import { fakeAudit } from '../support/audit.js';
import { at, fakes, task } from './fakes.js';

const request = (id, kind = 'submission') => ({ id, kind, taskId: id, requestedAt: at(0) });
const target = (taskId) => ({ discordId: '1', taskId, taskTitle: 'skit' });
const MOVE = { from: at(0), to: at(2 * DAY) };

const world = ({ found = {}, moves = {}, expire = true, listUnanswered = [], unansweredFor = null } = {}) => {
    const tasks = fakes({ findById: (id) => found[id] ?? null, resumeAfterReview: (id) => moves[id] ?? null });
    const requests = fakes({ expire, listUnanswered, unansweredFor });
    const audit = fakeAudit();
    return {
        stores: { tasks: tasks.port, requests: requests.port, audit },
        moved: () => tasks.calls.filter(([name]) => name === 'resumeAfterReview'),
        entries: audit.entries,
        asked: requests.calls,
    };
};

describe('requests nobody answered', () => {
    const close = async (run, keepGoing = async () => true) => {
        const told = [];
        const finished = await createReviewService(run.stores).closeUnanswered(async (closed) => {
            told.push(closed);
        }, keepGoing);
        return { told, finished };
    };

    test('are closed, recorded, and announced with the deadline the member has now', async () => {
        const all = [request('a'), request('b', 'extension'), request('done'), request('gone')];
        const found = { a: task('a'), b: task('b', { status: 'LATE' }), done: task('done', { status: 'COMPLETED' }) };
        const run = world({ found, moves: { a: MOVE }, listUnanswered: all });
        const { told, finished } = await close(run);
        assert.equal(finished, true);
        assert.deepEqual(told, [
            { request: all[0], task: { ...found.a, deadline: MOVE.to } },
            { request: all[1], task: found.b },
        ]);
        assert.deepEqual(run.moved(), [
            ['resumeAfterReview', 'a', at(0)],
            ['resumeAfterReview', 'b', at(0)],
        ]);
        assert.deepEqual(run.entries, [
            { action: 'submission.expired', target: target('a'), change: { deadline: MOVE } },
            { action: 'extension.expired', target: target('b') },
        ]);
    });

    test('are left alone when somebody answered in the meantime', async () => {
        const run = world({ found: { a: task('a') }, expire: false, listUnanswered: [request('a')] });
        assert.deepEqual(await close(run), { told: [], finished: true });
        assert.deepEqual([run.moved(), run.entries], [[], []]);
    });

    test('stop when the lease is lost', async () => {
        const found = { a: task('a'), b: task('b') };
        const run = world({ found, listUnanswered: [request('a'), request('b')] });
        const { told, finished } = await close(run, async () => false);
        assert.deepEqual([told.length, finished], [1, false]);
    });
});

describe('asking again after nobody answered', () => {
    test('settles the old request first', async () => {
        const run = world({ found: { a: task('a') }, moves: { a: MOVE }, unansweredFor: request('a') });
        const settled = await settleBeforeAsking(run.stores, 'submission', task('a'));
        assert.deepEqual(settled.deadline, MOVE.to);
        assert.deepEqual(run.asked, [
            ['unansweredFor', 'submission', 'a'],
            ['expire', 'a'],
        ]);
    });

    test('goes on with the task as it was when there is nothing to settle', async () => {
        const mine = task('a');
        const nothing = world();
        assert.equal(await settleBeforeAsking(nothing.stores, 'submission', mine), mine);
        assert.deepEqual(nothing.entries, []);
        const answered = world({ expire: false, unansweredFor: request('a') });
        assert.equal(await settleBeforeAsking(answered.stores, 'submission', mine), mine);
    });
});
