import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    ConfigError,
    canExtend,
    countExtensionsUsed,
    isExtended,
    withExtended,
    msToDays,
    resolveExtensionMs,
} from '../../Utils/domain/extensions.ts';

const DAY = 24 * 60 * 60 * 1000;
const rules = {
    flat: { name: 'Flat', tasks: {}, extension: 3 * DAY },
    split: { name: 'Split', tasks: {}, extension: 7 * DAY, taskExtensions: { skit: 2 * DAY, story: 4 * DAY } },
};

test('counts extensions from extensionCount alone', () => {
    assert.deepEqual(
        [{}, { extensionCount: 0 }, { extensionCount: 2 }, { extensionCount: 1 }].map(countExtensionsUsed),
        [0, 0, 2, 1],
    );
    const allowed = (limit) => [{}, { extensionCount: 1 }, { extensionCount: 2 }].map((task) => canExtend(task, limit));
    assert.deepEqual(allowed(2), [true, true, false]);
    assert.deepEqual(allowed(1), [true, false, false]);
});

test('prefers the length set on the task, then the one for its type, then the role length', () => {
    const resolve = (roleCategoryId, taskType, customExtension) =>
        resolveExtensionMs({ roleCategoryId, taskType, customExtension }, rules);
    assert.equal(resolve('split', 'skit', DAY), DAY);
    assert.equal(resolve('split', 'skit', null), 2 * DAY);
    assert.equal(resolve('split', 'story', 0), 4 * DAY);
    assert.equal(resolve('split', 'color_mv'), 7 * DAY);
    assert.equal(resolve('flat', 'skit'), 3 * DAY);
});

test('matches a task type exactly', () => {
    for (const taskType of ['short_skit', 'custom', 'toString']) {
        assert.equal(resolveExtensionMs({ roleCategoryId: 'split', taskType }, rules), 7 * DAY);
    }
});

test('throws a ConfigError for an unknown role', () => {
    assert.throws(
        () => resolveExtensionMs({ roleCategoryId: 'gone', taskType: 'skit' }, rules),
        (error) =>
            error instanceof ConfigError &&
            error.name === 'ConfigError' &&
            error.code === 'CONFIG_MISSING_ROLE' &&
            error.message === 'Role category gone is not present in config.RULES',
    );
});

test('converts milliseconds to whole days, rounding down', () => {
    assert.deepEqual([0, DAY - 1, DAY, 3.5 * DAY].map(msToDays), [0, 0, 1, 3]);
});

test('is extended once a counted extension was used', () => {
    assert.deepEqual([undefined, null, '1', 0, 1, 2].map(isExtended), [false, false, false, false, true, true]);
    assert.deepEqual(withExtended({ id: 'a', extensionCount: 1 }), { id: 'a', extensionCount: 1, hasExtended: true });
    assert.deepEqual(withExtended({ id: 'b' }), { id: 'b', hasExtended: false });
});
