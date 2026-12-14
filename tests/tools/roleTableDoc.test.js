import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import * as prettier from 'prettier';
import { DAY, WEEK } from '../../Utils/domain/durations.ts';
import { extensionOf, lengthOf, renderRoleTable, roleRows, thresholdRows } from '../../tools/roleTableDoc.js';

const PAGE = 'docs/functional/role-table.md';
const run = promisify(execFile);
const CLI = fileURLToPath(new URL('../../tools/check-role-table-doc.js', import.meta.url));

test('the committed role table page matches Config/roleTable.ts', async () => {
    const options = { ...(await prettier.resolveConfig(PAGE)), filepath: PAGE };
    assert.equal(await readFile(PAGE, 'utf8'), await prettier.format(renderRoleTable(), options));
});

test('lengths read in whole weeks when they can, otherwise days', () => {
    assert.equal(lengthOf(WEEK), '1 week');
    assert.equal(lengthOf(3 * WEEK), '3 weeks');
    assert.equal(lengthOf(DAY), '1 day');
    assert.equal(lengthOf(3 * DAY), '3 days');
});

test('a role with one extension shows it; one with several names each kind it has', () => {
    assert.equal(extensionOf({ extension: 2 * WEEK }), '2 weeks');
    assert.equal(
        extensionOf({ extension_skit: WEEK, extension_story: 2 * DAY, extension_mv: 2 * WEEK }),
        '1 week for skits, 2 days for stories, 2 weeks for everything else',
    );
    assert.equal(extensionOf({ extension_mv: WEEK }), '1 week for everything else');
});

test('rows list each role with its crew flag and task lengths', () => {
    assert.deepEqual(
        roleRows([
            { name: 'VA', crew: true, tasks: { skit: 2 * WEEK }, extension: WEEK },
            { name: 'BOT DEV', crew: false, tasks: { bug_fix: 3 * DAY }, extension: 3 * DAY },
        ]),
        [
            { role: 'VA', crew: 'Yes', tasks: '`skit` 2 weeks', extension: '1 week' },
            { role: 'BOT DEV', crew: 'No', tasks: '`bug_fix` 3 days', extension: '3 days' },
        ],
    );
});

test('reminder rows go from the shortest tasks to the longest', () => {
    const rows = thresholdRows({
        SHORT_TASK: { duration: WEEK, firstReminder: 2 * DAY, finalReminder: DAY },
        MEDIUM_TASK: { duration: 3 * WEEK, firstReminder: 5 * DAY, finalReminder: DAY },
        LONG_TASK: { firstReminder: WEEK, finalReminder: DAY },
    });
    assert.deepEqual(
        rows.map((row) => [row.length, row.firstReminder, row.finalReminder]),
        [
            ['Up to 1 week', 2 * DAY, DAY],
            ['Up to 3 weeks', 5 * DAY, DAY],
            ['Longer', WEEK, DAY],
        ],
    );
});

test('the check fails on a stale or missing page, --update rewrites it, and then it passes', async () => {
    const file = path.join(await mkdtemp(path.join(tmpdir(), 'role-table-doc-')), 'role-table.md');
    await writeFile(file, '# old\n');
    await assert.rejects(run(process.execPath, [CLI, '--file', file]), (error) => {
        assert.equal(error.code, 1);
        assert.equal(error.stderr, 'Role table page does not match Config/roleTable.ts; run npm run docs:roles\n');
        return true;
    });
    const written = await run(process.execPath, [CLI, '--file', file, '--update']);
    assert.equal(written.stdout, 'Role table page written from Config/roleTable.ts\n');
    assert.equal(await readFile(file, 'utf8'), await readFile(PAGE, 'utf8'));
    const missing = await run(process.execPath, [CLI, '--file', path.join(path.dirname(file), 'missing.md')]).catch(
        (error) => error,
    );
    assert.equal(missing.code, 1);
    const passed = await run(process.execPath, [CLI, '--file', file]);
    assert.equal(passed.stdout, 'Role table page matches Config/roleTable.ts\n');
});
