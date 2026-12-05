import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const SCRIPT = fileURLToPath(new URL('../../tools/scheduler-scale.js', import.meta.url));
const ENVIRONMENT = new URL('../support/environment.js', import.meta.url).href;

test('the scheduler scale run seeds a throwaway database and times each scan', { timeout: 120_000 }, async () => {
    const { stdout } = await run(process.execPath, [
        '--import',
        ENVIRONMENT,
        SCRIPT,
        '--tasks',
        '400',
        '--members',
        '40',
        '--overdue-share',
        '0.5',
        '--horizon-days',
        '10',
    ]);
    const report = JSON.parse(stdout);
    assert.deepEqual([report.pendingTasks, report.members], [400, 40]);
    assert.ok(report.overdue.count > 0 && report.overdue.count < 400);
    assert.ok(report.dueReminders.count > 0);
    assert.equal(report.lateNotices.count, 0);
    assert.equal(report.findDueWorkMs, report.dueReminders.ms + report.overdue.ms + report.lateNotices.ms);
});
