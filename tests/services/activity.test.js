import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createActivityService, HISTORY_SORT, REQUESTS_SHOWN, TASK_SORT } from '../../Services/activityService.ts';
import { decodeCursor } from '../../Utils/domain/cursor.ts';
import { DAY, WEEK } from '../../Utils/domain/durations.ts';
import { fakes, NOW, at } from './fakes.js';
import { limits } from '../support/limits.js';

const task = (id, fields = {}) => ({
    _id: id,
    taskName: `Task ${id}`,
    taskType: 'skit',
    roleName: 'VA',
    status: 'PENDING',
    assignedAt: at(-DAY),
    deadline: at(DAY),
    completedAt: null,
    extensionCount: 0,
    hasExtended: false,
    ...fields,
});

const service = (answers) => {
    const records = fakes(answers);
    return {
        calls: records.calls,
        ...createActivityService({ records: records.port, clock: { now: () => NOW }, limits }),
    };
};

describe('activity', () => {
    test('sorts tasks newest first and history latest first', () => {
        assert.deepEqual([TASK_SORT, HISTORY_SORT, REQUESTS_SHOWN], ['-assignedAt', '-at', 50]);
    });

    test('counts a member stats from their tasks', async () => {
        const done = {
            status: 'COMPLETED',
            roleName: 'VA',
            month: '2026-06',
            onTime: true,
            count: 1,
            extensions: 0,
            first: 'a',
        };
        const run = service({ taskGroups: [done] });
        const stats = await run.stats('1');
        assert.deepEqual([stats.total, stats.completed, stats.onTimeRate], [1, 1, 100]);
        assert.deepEqual(stats.monthly.at(-1), { month: '2026-06', completed: 1 });
        assert.deepEqual(run.calls, [['taskGroups', '1']]);
    });

    test('pages tasks with a status filter and a cursor', async () => {
        const rows = [task('a', { assignedAt: at(0) }), task('b', { assignedAt: at(-DAY) })];
        const run = service({ pageMemberTasks: rows });
        const page = await run.tasksPage('1', 'PENDING', { limit: 1, cursor: 'c' });
        assert.deepEqual(page.data, [rows[0]]);
        assert.deepEqual(decodeCursor(TASK_SORT, page.next), [at(0).toISOString(), 'a']);
        assert.deepEqual(run.calls, [['pageMemberTasks', '1', 'PENDING', { sort: TASK_SORT, limit: 1, cursor: 'c' }]]);
    });

    test('pages history for the actions of the chosen type', async () => {
        const event = {
            _id: 'e',
            at: at(0),
            action: 'strike.added',
            reason: 'late',
            change: null,
            taskId: null,
            taskTitle: null,
        };
        const run = service({ pageHistory: [event] });
        const page = await run.historyPage('1', 'strikes', { limit: 5 });
        assert.deepEqual(page, { data: [event], next: null });
        assert.deepEqual(run.calls, [
            [
                'pageHistory',
                '1',
                ['strike.added', 'strike.removed', 'strike.forgiven'],
                { sort: HISTORY_SORT, limit: 5, cursor: undefined },
            ],
        ]);
    });

    test('lists requests newest first with their task and whether each is still open', async () => {
        const requests = [
            {
                id: 'r1',
                kind: 'submission',
                taskId: 'a',
                reason: null,
                requestedAt: at(-DAY),
                status: 'pending',
                decidedAt: null,
            },
            {
                id: 'r2',
                kind: 'extension',
                taskId: 'b',
                reason: 'busy',
                requestedAt: at(-2 * DAY),
                status: 'pending',
                decidedAt: null,
            },
            {
                id: 'r3',
                kind: 'hiatus',
                taskId: null,
                reason: 'exams',
                requestedAt: at(0),
                status: 'pending',
                decidedAt: null,
            },
            {
                id: 'r4',
                kind: 'submission',
                taskId: 'gone',
                reason: null,
                requestedAt: at(-3 * DAY),
                status: 'pending',
                decidedAt: null,
            },
            {
                id: 'r5',
                kind: 'submission',
                taskId: 'a',
                reason: null,
                requestedAt: at(-3 * WEEK),
                status: 'approved',
                decidedAt: at(-WEEK),
            },
            {
                id: 'r6',
                kind: 'hiatus',
                taskId: null,
                reason: 'trip',
                requestedAt: at(-3 * WEEK),
                status: 'pending',
                decidedAt: null,
            },
        ];
        const run = service({
            memberRequests: requests,
            tasksByIds: [task('a', { status: 'LATE' }), task('b', { status: 'COMPLETED' })],
        });
        const listed = await run.requests('1');
        assert.deepEqual(
            listed.map(({ id, state, task: found }) => [id, state, found?._id ?? null]),
            [
                ['r3', 'open', null],
                ['r1', 'open', 'a'],
                ['r2', 'closed', 'b'],
                ['r4', 'closed', null],
                ['r5', 'approved', 'a'],
                ['r6', 'expired', null],
            ],
        );
        assert.deepEqual(listed[1], {
            id: 'r1',
            kind: 'submission',
            state: 'open',
            reason: null,
            requestedAt: at(-DAY),
            decidedAt: null,
            task: { _id: 'a', taskName: 'Task a', taskType: 'skit', roleName: 'VA', status: 'LATE' },
        });
        assert.deepEqual(run.calls, [
            ['memberRequests', '1', REQUESTS_SHOWN],
            ['tasksByIds', ['a', 'b', 'gone']],
        ]);
    });

    test('shows at most fifty requests', async () => {
        const many = Array.from({ length: 60 }, (_, index) => ({
            id: `r${String(index)}`,
            kind: 'hiatus',
            taskId: null,
            reason: 'x',
            requestedAt: at(-index * DAY),
            status: 'denied',
            decidedAt: at(0),
        }));
        const listed = await service({ memberRequests: many, tasksByIds: [] }).requests('1');
        assert.equal(listed.length, 50);
        assert.equal(listed.at(-1).id, 'r49');
    });
});
