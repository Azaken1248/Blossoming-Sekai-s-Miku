import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAnalyticsService, MEMBERS_SORT } from '../../Services/analyticsService.ts';
import { encodeCursor } from '../../Utils/domain/cursor.ts';

const recording = () => {
    const calls = [];
    const records = {
        pageAssignments: async (filter, page) => {
            calls.push(['pageAssignments', filter, page]);
            return [
                { _id: 'a', deadline: 'd1' },
                { _id: 'b', deadline: 'd2' },
            ];
        },
        pageRoster: async (page) => {
            calls.push(['pageRoster', page]);
            return [{ _id: 'm', joinedAt: 'j' }];
        },
        groupAssignments: async (match, field) => {
            calls.push(['groupAssignments', match, field]);
            return ['group'];
        },
    };
    return { calls, service: createAnalyticsService({ records }) };
};

test('assignments are filtered, sorted and paged by cursor', async () => {
    const { calls, service } = recording();
    const result = await service.assignmentsPage({ status: 'LATE', sort: 'deadline' }, { limit: 1, cursor: 'c' });
    assert.deepEqual(result, {
        data: [{ _id: 'a', deadline: 'd1', hasExtended: false }],
        next: encodeCursor('deadline', { _id: 'a', deadline: 'd1' }),
    });
    assert.deepEqual(calls, [['pageAssignments', { status: 'LATE' }, { sort: 'deadline', limit: 1, cursor: 'c' }]]);
});

test('members are paged newest first', async () => {
    const { calls, service } = recording();
    assert.equal(MEMBERS_SORT, '-joinedAt');
    assert.deepEqual(await service.membersPage({ limit: 5 }), { data: [{ _id: 'm', joinedAt: 'j' }], next: null });
    assert.deepEqual(calls, [['pageRoster', { sort: '-joinedAt', limit: 5, cursor: undefined }]]);
});

test('stats are grouped by the asked field within the filter', async () => {
    const { calls, service } = recording();
    assert.deepEqual(await service.stats({ groupBy: 'roleName', taskType: 'skit' }), {
        groupBy: 'roleName',
        data: ['group'],
    });
    assert.deepEqual(calls, [['groupAssignments', { taskType: 'skit' }, 'roleName']]);
});
