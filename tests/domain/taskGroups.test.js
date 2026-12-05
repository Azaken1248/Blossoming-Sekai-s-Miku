import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countOf, statusCounts, statusOf, withStatus } from '../../Utils/domain/taskGroups.ts';

test('counts tasks by status, reading a missing status as pending', () => {
    const rows = [
        { status: 'PENDING', count: 2 },
        { status: null, count: 1 },
        { status: 'COMPLETED', count: 4 },
        { status: 'LATE', count: 3 },
        { status: 'EXCUSED', count: 5 },
    ];
    assert.deepEqual(statusCounts(rows), { total: 15, pending: 3, completed: 4, late: 3, excused: 5 });
    assert.deepEqual(statusCounts([]), { total: 0, pending: 0, completed: 0, late: 0, excused: 0 });
    assert.deepEqual([statusOf({ status: null }), statusOf({ status: 'LATE' })], ['PENDING', 'LATE']);
    assert.deepEqual(withStatus(rows, 'PENDING'), [rows[0], rows[1]]);
    assert.equal(countOf([]), 0);
});
