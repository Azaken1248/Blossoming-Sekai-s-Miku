import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { HISTORY_ACTIONS, HISTORY_TYPES, historyActions } from '../../Utils/domain/history.ts';
import { lastMonths, memberStats, STAT_MONTHS } from '../../Utils/domain/memberStats.ts';
import {
    APPROVAL_LIFETIME_MS,
    REQUEST_KINDS,
    requestState,
    STORED_REQUEST_STATUSES,
    TASK_REQUEST_KINDS,
} from '../../Utils/domain/requests.ts';

const NOW = new Date('2026-12-15T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const ago = (ms) => new Date(NOW.getTime() - ms);

describe('requests', () => {
    test('are submissions, extensions and hiatus, kept 14 days', () => {
        assert.deepEqual(TASK_REQUEST_KINDS, ['submission', 'extension']);
        assert.deepEqual(REQUEST_KINDS, ['submission', 'extension', 'hiatus']);
        assert.deepEqual(STORED_REQUEST_STATUSES, ['pending', 'approved', 'denied']);
        assert.equal(APPROVAL_LIFETIME_MS, 14 * DAY);
    });

    test('a decided request says how it was decided', () => {
        for (const status of ['approved', 'denied']) {
            assert.equal(requestState({ status, requestedAt: ago(30 * DAY), taskOpen: false }, NOW), status);
        }
    });

    test('a pending request is open, closed when its task finished, and expired once its buttons stop working', () => {
        const pending = (age, taskOpen = true) =>
            requestState({ status: 'pending', requestedAt: ago(age), taskOpen }, NOW);
        assert.equal(pending(0), 'open');
        assert.equal(pending(APPROVAL_LIFETIME_MS), 'open');
        assert.equal(pending(APPROVAL_LIFETIME_MS + 1), 'expired');
        assert.equal(pending(DAY, false), 'closed');
        assert.equal(pending(APPROVAL_LIFETIME_MS + 1, false), 'expired');
    });
});

describe('history', () => {
    test('groups the audit actions a member sees about themselves', () => {
        assert.deepEqual(HISTORY_TYPES, ['all', 'strikes', 'hiatus', 'tasks', 'membership']);
        assert.deepEqual(Object.keys(HISTORY_ACTIONS), HISTORY_TYPES.slice(1));
        assert.deepEqual(historyActions('strikes'), ['strike.added', 'strike.removed', 'strike.forgiven']);
        assert.deepEqual(historyActions('hiatus'), ['hiatus.started', 'hiatus.denied', 'hiatus.ended']);
        assert.equal(historyActions('tasks').length, 8);
        assert.deepEqual(historyActions('membership'), [
            'member.onboarded',
            'member.reactivated',
            'member.deboarded',
            'member.demoted',
        ]);
        assert.deepEqual(historyActions('all'), Object.values(HISTORY_ACTIONS).flat());
        assert.ok(!historyActions('all').includes('admin.override'));
    });
});

const task = (fields = {}) => ({
    status: 'COMPLETED',
    roleName: 'VA',
    deadline: new Date('2026-12-10T00:00:00.000Z'),
    completedAt: new Date('2026-12-09T00:00:00.000Z'),
    extensionCount: 0,
    ...fields,
});

describe('member stats', () => {
    test('the last twelve months end with this one, across a year end', () => {
        assert.equal(STAT_MONTHS, 12);
        assert.deepEqual(lastMonths(NOW), [
            '2026-01',
            '2026-02',
            '2026-03',
            '2026-04',
            '2026-05',
            '2026-06',
            '2026-07',
            '2026-08',
            '2026-09',
            '2026-10',
            '2026-11',
            '2026-12',
        ]);
        assert.deepEqual(lastMonths(new Date('2026-02-28T23:00:00.000Z'), 3), ['2025-12', '2026-01', '2026-02']);
    });

    test('count each status, on time and late, extensions, months and roles', () => {
        const stats = memberStats(
            [
                task(),
                task({ roleName: 'Editor', completedAt: new Date('2026-12-10T00:00:00.000Z') }),
                task({
                    roleName: 'Editor',
                    completedAt: new Date('2026-11-20T00:00:00.000Z'),
                    deadline: new Date('2026-11-19T00:00:00.000Z'),
                    extensionCount: 2,
                }),
                task({ completedAt: null, roleName: 'Mixer' }),
                task({
                    completedAt: new Date('2024-01-01T00:00:00.000Z'),
                    deadline: new Date('2024-02-01T00:00:00.000Z'),
                }),
                task({ status: 'PENDING', completedAt: null, extensionCount: 1 }),
                task({ status: 'LATE', completedAt: null }),
                task({ status: 'LATE', completedAt: null }),
                task({ status: 'EXCUSED', completedAt: null }),
            ],
            NOW,
        );
        assert.deepEqual(
            { ...stats, monthly: stats.monthly.filter(({ completed }) => completed > 0) },
            {
                total: 9,
                open: 1,
                overdue: 2,
                completed: 5,
                completedOnTime: 3,
                completedLate: 1,
                excused: 1,
                onTimeRate: 75,
                extensionsUsed: 3,
                monthly: [
                    { month: '2026-11', completed: 1 },
                    { month: '2026-12', completed: 2 },
                ],
                byRole: [
                    { roleName: 'Editor', completed: 2 },
                    { roleName: 'VA', completed: 2 },
                    { roleName: 'Mixer', completed: 1 },
                ],
            },
        );
        assert.equal(stats.monthly.length, 12);
    });

    test('rounds the on-time rate, and has none until something finished with a date', () => {
        const rate = (tasks) => memberStats(tasks, NOW).onTimeRate;
        assert.equal(rate([task(), task(), task({ completedAt: new Date('2026-12-11T00:00:00.000Z') })]), 67);
        assert.equal(
            rate([
                task({ completedAt: new Date('2026-12-11T00:00:00.000Z') }),
                task(),
                task({ completedAt: new Date('2026-12-12T00:00:00.000Z') }),
            ]),
            33,
        );
        assert.equal(rate([task({ completedAt: null })]), null);
        assert.equal(rate([]), null);
        assert.deepEqual(memberStats([], NOW).byRole, []);
    });

    test('lists roles by completed work, then by name', () => {
        const stats = memberStats(
            [task({ roleName: 'b' }), task({ roleName: 'a' }), task({ roleName: 'c' }), task({ roleName: 'c' })],
            NOW,
        );
        assert.deepEqual(
            stats.byRole.map(({ roleName }) => roleName),
            ['c', 'a', 'b'],
        );
    });
});
