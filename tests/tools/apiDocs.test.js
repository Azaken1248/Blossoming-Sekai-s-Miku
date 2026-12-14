import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { ROUTES } from '../../API/v1/docs/catalogue.ts';
import { buildSpec } from '../../API/v1/docs/spec.ts';
import { renderPages, SITE } from '../../tools/apiDocs.js';

const run = promisify(execFile);
const CLI = fileURLToPath(new URL('../../tools/check-api-docs.js', import.meta.url));

test('every route has a section on its group page, with its access and answers', () => {
    const pages = renderPages();
    for (const route of ROUTES) {
        const page = pages[`${route.group.toLowerCase()}.md`];
        assert.ok(page.includes(`\`${route.method.toUpperCase()} /api/v1${route.path}\``), route.path);
    }
    assert.match(pages['tasks.md'], /\*\*Who may call it:\*\* An API key with the `write` scope/);
    assert.match(
        pages['members.md'],
        /\| `discordId` \| path \| string \| yes \| matches `\^\\d\{17,20\}\$`; A Discord id \|/,
    );
    assert.match(pages['me.md'], /A website login, with the `x-csrf-token` header/);
    assert.match(pages['docs.md'], /\*\*Who may call it:\*\* Anyone\./);
    assert.match(pages['analytics.md'], /Open when `READ_ACCESS=public`/);
});

test('a group with no routes stops the build', () => {
    const spec = buildSpec(ROUTES.filter((route) => route.group !== 'Me'));
    assert.throws(() => renderPages(spec), /No routes in the Me group/);
});

test('the docs command fails on a stale reference, and --update rewrites it to pass', async () => {
    const site = await mkdtemp(path.join(tmpdir(), 'api-docs-'));
    await writeFile(path.join(site, 'members.md'), '# old\n');
    await assert.rejects(
        run(process.execPath, ['--import', './tests/support/environment.js', CLI, '--site', site]),
        (error) => {
            assert.equal(error.code, 1);
            assert.match(error.stderr, /^API reference out of date: openapi\.json, members\.md, tasks\.md/);
            return true;
        },
    );
    const written = await run(process.execPath, [
        '--import',
        './tests/support/environment.js',
        CLI,
        '--site',
        site,
        '--update',
    ]);
    assert.match(written.stdout, /^API reference written: openapi\.json, members\.md/);
    assert.equal(
        await readFile(path.join(site, 'tasks.md'), 'utf8'),
        await readFile(path.join(SITE, 'tasks.md'), 'utf8'),
    );
    const passed = await run(process.execPath, ['--import', './tests/support/environment.js', CLI, '--site', site]);
    assert.equal(passed.stdout, 'API reference matches the routes and schemas\n');
});
