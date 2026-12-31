import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatStrikes, isNearLimit, shouldDemote } from '../../Utils/domain/strikes.ts';

const forCounts = (check, limit) => [0, 1, 2, 3, 4].map((count) => check(count, limit));

test('demotes from the limit upwards', () => {
    assert.deepEqual(forCounts(shouldDemote, 3), [false, false, false, true, true]);
    assert.deepEqual(forCounts(shouldDemote, 2), [false, false, true, true, true]);
});

test('is near the limit one strike below it, and never without a strike', () => {
    assert.deepEqual(forCounts(isNearLimit, 3), [false, false, true, true, true]);
    assert.deepEqual(forCounts(isNearLimit, 1), [false, true, true, true, true]);
});

test('formats a count against the limit, treating a missing count as zero', () => {
    assert.deepEqual(
        [0, 2, null, undefined].map((count) => formatStrikes(count, 3)),
        ['0/3', '2/3', '0/3', '0/3'],
    );
    assert.equal(formatStrikes(1, 5), '1/5');
});
