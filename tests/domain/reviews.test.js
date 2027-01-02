import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { DAY, HOUR } from '../../Utils/domain/durations.ts';
import { askedInTime, deadlineAfterReview, onHold, waitingSince } from '../../Utils/domain/reviews.ts';

const at = (ms) => new Date(Date.UTC(2027, 0, 1) + ms);
const LEAST = 2 * DAY;

const after = (deadline, requested, answered, topUpUsed = false) => {
    const next = deadlineAfterReview({
        deadline: at(deadline),
        requestedAt: at(requested),
        answeredAt: at(answered),
        topUpUsed,
        leastMs: LEAST,
    });
    return [next.deadline.getTime() - at(0).getTime(), next.reviewTopUpUsed];
};

describe('the deadline after an answer', () => {
    test('stays when at least two days are left anyway', () => {
        assert.deepEqual(after(10 * DAY, 0, DAY), [10 * DAY, false]);
        assert.deepEqual(after(3 * DAY, 0, DAY), [3 * DAY, false]);
    });

    test('is topped up to two days, which uses the top-up', () => {
        assert.deepEqual(after(HOUR, 0, 3 * DAY), [5 * DAY, true]);
        assert.deepEqual(after(2 * DAY - 1, 0, DAY), [3 * DAY, true]);
    });

    test('after the top-up only gives back what was left when they asked', () => {
        assert.deepEqual(after(HOUR, 0, 3 * DAY, true), [3 * DAY + HOUR, true]);
        assert.deepEqual(after(HOUR, 0, 0, true), [HOUR, true]);
    });

    test('never counts more than two days as left', () => {
        assert.deepEqual(after(10 * DAY, 0, 20 * DAY), [22 * DAY, false]);
        assert.deepEqual(after(10 * DAY, 0, 20 * DAY, true), [22 * DAY, true]);
    });

    test('asking over and over, answered at once, gains nothing after the first time', () => {
        let [deadline, used] = after(HOUR, 0, 0);
        assert.deepEqual([deadline, used], [LEAST, true]);
        for (let round = 1; round <= 20; round += 1) {
            [deadline, used] = after(deadline, round * HOUR, round * HOUR, used);
            assert.deepEqual([deadline, used], [LEAST, true]);
        }
    });
});

describe('waiting for an answer', () => {
    const task = { id: 'a', deadline: at(DAY) };
    const request = (taskId, requested) => ({ taskId, requestedAt: at(requested) });

    test('holds a task only when it was asked before the deadline', () => {
        assert.equal(askedInTime(at(0), at(1)), true);
        assert.equal(askedInTime(at(1), at(1)), false);
        assert.equal(askedInTime(at(0), null), false);
        assert.equal(onHold(task, [request('b', 0), request('a', DAY - 1)]), true);
        assert.equal(onHold(task, [request('b', 0), request('a', DAY)]), false);
        assert.equal(onHold(task, []), false);
    });

    test('counts from the first request of each task', () => {
        const since = waitingSince([request('a', 2), request('b', 5), request('a', 1), request('a', 3)]);
        assert.deepEqual(
            [...since],
            [
                ['a', at(1)],
                ['b', at(5)],
            ],
        );
    });
});
