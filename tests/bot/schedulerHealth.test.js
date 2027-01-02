import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

const NOW = Date.parse('2026-06-15T12:00:00.000Z');

let scheduler;

before(async () => {
    scheduler = await import('../../Discord/scheduler.ts');
});

describe('schedulerHealthy', () => {
    test('needs a finished run within two intervals', () => {
        const at = (last) => ({ lastRunAt: () => last, stop: async () => {} });
        const interval = scheduler.SCHEDULER_INTERVAL_MS;
        assert.equal(scheduler.schedulerHealthy(scheduler.IDLE_SCHEDULER, NOW), false);
        assert.equal(scheduler.IDLE_SCHEDULER.lastRunAt(), null);
        assert.equal(scheduler.schedulerHealthy(at(null), NOW), false);
        assert.equal(scheduler.schedulerHealthy(at(NOW - 2 * interval), NOW), true);
        assert.equal(scheduler.schedulerHealthy(at(NOW - 2 * interval - 1), NOW), false);
    });
});
