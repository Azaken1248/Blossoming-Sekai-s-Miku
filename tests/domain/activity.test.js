import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { HISTORY_ACTIONS, HISTORY_TYPES, historyActions } from '../../Utils/domain/history.ts';
import { lastMonths, memberStats, STAT_MONTHS } from '../../Utils/domain/memberStats.ts';
import {
    APPROVAL_LIFETIME_MS,
    REQUEST_KINDS,
    isBeingPosted,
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
        assert.deepEqual(STORED_REQUEST_STATUSES, ['pending', 'approved', 'denied', 'expired', 'closed']);
        assert.equal(APPROVAL_LIFETIME_MS, 14 * DAY);
    });

    test('a decided request says how it was decided', () => {
        for (const status of ['approved', 'denied', 'expired', 'closed']) {
            assert.equal(requestState({ status, requestedAt: ago(30 * DAY), taskOpen: false }, NOW), status);
        }
    });

    test('a request counts as being posted during its first minute', () => {
        assert.equal(isBeingPosted(ago(59_999), NOW), true);
        assert.equal(isBeingPosted(ago(60_000), NOW), false);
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
        assert.equal(historyActions('tasks').length, 9);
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

const group = (fields = {}) => ({
    status: 'COMPLETED',
    roleName: 'VA',
    month: '2026-12',
    onTime: true,
    count: 1,
    extensions: 0,
    first: '1',
    ...fields,
});

const unfinished = { month: null, onTime: null };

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
                group(),
                group({ roleName: 'Editor' }),
                group({ roleName: 'Editor', month: '2026-11', onTime: false, extensions: 2 }),
                group({ ...unfinished, roleName: 'Mixer' }),
                group({ month: '2024-01' }),
                group({ ...unfinished, status: 'PENDING', extensions: 1 }),
                group({ ...unfinished, status: 'LATE', count: 2 }),
                group({ ...unfinished, status: 'EXCUSED' }),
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

    test('weighs each group by its count, and reads a missing status as open and a missing role as blank', () => {
        const stats = memberStats(
            [
                group({ count: 3, extensions: 4 }),
                group({ count: 2, onTime: false, roleName: null }),
                group({ ...unfinished, status: null, count: 4, extensions: 1 }),
            ],
            NOW,
        );
        assert.deepEqual(
            [stats.total, stats.open, stats.completed, stats.completedOnTime, stats.completedLate, stats.onTimeRate],
            [9, 4, 5, 3, 2, 60],
        );
        assert.equal(stats.extensionsUsed, 5);
        assert.deepEqual(stats.monthly.at(-1), { month: '2026-12', completed: 5 });
        assert.deepEqual(stats.byRole, [
            { roleName: 'VA', completed: 3 },
            { roleName: '', completed: 2 },
        ]);
    });

    test('rounds the on-time rate, and has none until something finished with a date', () => {
        const rate = (groups) => memberStats(groups, NOW).onTimeRate;
        assert.equal(rate([group({ count: 2 }), group({ onTime: false })]), 67);
        assert.equal(rate([group({ onTime: false, count: 2 }), group()]), 33);
        assert.equal(rate([group(unfinished)]), null);
        assert.equal(rate([]), null);
        assert.deepEqual(memberStats([], NOW).byRole, []);
    });

    test('lists roles by completed work, then by name', () => {
        const stats = memberStats(
            [group({ roleName: 'b' }), group({ roleName: 'a' }), group({ roleName: 'c', count: 2 })],
            NOW,
        );
        assert.deepEqual(
            stats.byRole.map(({ roleName }) => roleName),
            ['c', 'a', 'b'],
        );
    });
});
