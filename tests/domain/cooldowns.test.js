import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { COOLDOWN_MS, createCooldowns, secondsLeft } from '../../Utils/domain/cooldowns.ts';

describe('cooldowns', () => {
    test('are set for the read commands only', () => {
        assert.deepEqual(COOLDOWN_MS, {
            history: 10_000,
            checkfree: 10_000,
            tasks: 10_000,
            profile: 10_000,
            card: 30_000,
        });
    });

    test('hold back a repeat by the same member until the time is up, then start again', () => {
        let now = 1_000;
        const cooldowns = createCooldowns({ card: 30_000 }, () => now);
        assert.equal(cooldowns.wait('1', 'card'), 0);
        now += 29_999;
        assert.equal(cooldowns.wait('1', 'card'), 1);
        now += 1;
        assert.equal(cooldowns.wait('1', 'card'), 0);
        now += 5_000;
        assert.equal(cooldowns.wait('1', 'card'), 25_000);
    });

    test('keep members and commands apart, and leave other commands free', () => {
        const cooldowns = createCooldowns({ card: 30_000, tasks: 10_000 }, () => 0);
        assert.equal(cooldowns.wait('1', 'card'), 0);
        assert.equal(cooldowns.wait('2', 'card'), 0);
        assert.equal(cooldowns.wait('1', 'tasks'), 0);
        assert.equal(cooldowns.wait('1', 'assign'), 0);
        assert.equal(cooldowns.wait('1', 'assign'), 0);
        assert.equal(cooldowns.wait('1', 'card'), 30_000);
    });

    test('forget every member when cleared', () => {
        const cooldowns = createCooldowns({ card: 30_000 }, () => 0);
        cooldowns.wait('1', 'card');
        cooldowns.clear();
        assert.equal(cooldowns.wait('1', 'card'), 0);
    });

    test('round the time left up to whole seconds', () => {
        assert.deepEqual([1, 999, 1_000, 1_001, 29_999].map(secondsLeft), [1, 1, 1, 2, 30]);
    });
});
