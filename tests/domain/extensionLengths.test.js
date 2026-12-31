import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROLE_TABLE } from '../../Config/roleTable.ts';
import { DAY, WEEK } from '../../Utils/domain/durations.ts';
import { resolveExtensionMs } from '../../Utils/domain/extensions.ts';

const LENGTHS = {
    va: { skit: WEEK, story: WEEK, joke_cover: WEEK, custom: WEEK },
    sva: { short_cover: 2 * WEEK, full_cover: 2 * WEEK, joke_cover: 2 * WEEK, custom: 2 * WEEK },
    translyricist: { short_cover: 2 * WEEK, full_cover: 2 * WEEK, custom: 2 * WEEK },
    lyricist: { short_song: 2 * WEEK, long_song: 2 * WEEK, custom: 2 * WEEK },
    composer: { short_song: 3 * WEEK, long_song: 3 * WEEK, custom: 3 * WEEK },
    editor: { skit: WEEK, story: WEEK, color_mv: 2 * WEEK, '2d_mv': 2 * WEEK, custom: 2 * WEEK },
    mixer: { short_cover: 2 * WEEK, full_cover: 2 * WEEK, custom: 2 * WEEK },
    artist: { custom_task: 2 * WEEK, custom: 2 * WEEK },
    skit_writer: { custom_task: WEEK, custom: WEEK },
    bot_dev: { bot_feature: 3 * DAY, bug_fix: 3 * DAY, custom: 3 * DAY },
};

test('every role and task type keeps the extension length members know', () => {
    const rules = Object.fromEntries(ROLE_TABLE.map((role) => [role.key, role]));
    const lengthsOf = ({ key, tasks }) =>
        [...Object.keys(tasks), 'custom'].map((taskType) => [
            taskType,
            resolveExtensionMs({ roleCategoryId: key, taskType }, rules),
        ]);
    assert.deepEqual(
        Object.fromEntries(ROLE_TABLE.map((role) => [role.key, Object.fromEntries(lengthsOf(role))])),
        LENGTHS,
    );
});
