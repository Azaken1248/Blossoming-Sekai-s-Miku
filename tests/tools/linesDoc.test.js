import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { customer, dev } from '../../Config/lines/line.ts';
import { renderLines } from '../../tools/linesDoc.js';

const PAGE = 'docs/functional/lines.md';
const run = promisify(execFile);
const CLI = fileURLToPath(new URL('../../tools/check-lines-doc.js', import.meta.url));

test('each line shows its key, its side, when it is used and its text as written', () => {
    const page = renderLines([
        {
            title: 'Songs',
            lines: { 'a.b': customer('Reply to /sing', '**Hi** {member}'), 'a.c': dev('An error', 'No') },
        },
    ]);
    assert.ok(
        page.endsWith(
            '## Songs\n\n**`a.b`** (crew): Reply to /sing\n\n```text\n**Hi** {member}\n```\n\n**`a.c`** (technical): An error\n\n```text\nNo\n```\n',
        ),
    );
});

test('the check fails on a stale or missing page, --update rewrites it, and then it passes', async () => {
    const file = path.join(await mkdtemp(path.join(tmpdir(), 'lines-doc-')), 'lines.md');
    await writeFile(file, '# old\n');
    for (const target of [file, path.join(path.dirname(file), 'missing.md')]) {
        await assert.rejects(run(process.execPath, [CLI, '--file', target]), (error) => {
            assert.equal(error.code, 1);
            assert.equal(error.stderr, 'Lines page does not match Config/lines/; run npm run docs:lines\n');
            return true;
        });
    }
    const written = await run(process.execPath, [CLI, '--file', file, '--update']);
    assert.equal(written.stdout, 'Lines page written from Config/lines/\n');
    assert.equal(await readFile(file, 'utf8'), await readFile(PAGE, 'utf8'));
    const passed = await run(process.execPath, [CLI, '--file', file]);
    assert.equal(passed.stdout, 'Lines page matches Config/lines/\n');
});
