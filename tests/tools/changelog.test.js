import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
    addRelease,
    changelogProblems,
    isEntry,
    latestVersion,
    nextVersion,
    notesOf,
    parseEntry,
    renderRelease,
} from '../../tools/changelog.js';
import { readEntries } from '../../tools/changelogFiles.js';

const run = promisify(execFile);
const tool = (name) => fileURLToPath(new URL(`../../tools/${name}`, import.meta.url));
const root = fileURLToPath(new URL('../../', import.meta.url));

const FIXED = 'bump: patch\n\n### Fixed\n\n- One thing.\n- Another thing\n  over two lines.\n';
const ADDED = 'bump: minor\n\n### Added\n\n- Something new.\n\n### Fixed\n\n- A third thing.\n';
const CHANGELOG = '# Changelog\n\nWhat changed.\n\n## 1.0.0 - 2026-06-05\n\nThe start.\n';

describe('an entry', () => {
    test('holds its version step and its lines by section', () => {
        const { bump, sections } = parseEntry('a.md', FIXED);
        assert.equal(bump, 'patch');
        assert.deepEqual([...sections], [['Fixed', ['- One thing.', '- Another thing\n  over two lines.']]]);
        assert.deepEqual(parseEntry('a.md', FIXED.replaceAll('\n', '\r\n')), parseEntry('a.md', FIXED));
    });

    test('may say that there is nothing to tell, with a reason', () => {
        assert.deepEqual(parseEntry('a.md', 'bump: none\n\nOnly tests.\n'), { bump: 'none', sections: new Map() });
        assert.throws(() => parseEntry('a.md', 'bump: none\n\n'), /^Error: a\.md: say why/);
    });

    for (const [why, text, message] of [
        ['no version step', '### Fixed\n\n- One.\n', /first line must be "bump: none", "patch", "minor", "major"/],
        ['an unknown version step', 'bump: huge\n\n### Fixed\n\n- One.\n', /first line must be/],
        ['an unknown section', 'bump: patch\n\n### Broken\n\n- One.\n', /"Broken" is not one of Added, Changed/],
        ['a repeated section', 'bump: patch\n\n### Fixed\n\n- One.\n\n### Fixed\n\n- Two.\n', /"Fixed" is there twice/],
        ['an empty section', 'bump: patch\n\n### Fixed\n', /"Fixed" is empty/],
        ['no section', 'bump: patch\n', /has no changelog lines/],
        ['a line outside a section', 'bump: patch\n\n- One.\n', /"- One\." is not a "### Section"/],
        ['a plain line in a section', 'bump: patch\n\n### Fixed\n\nOne.\n', /"One\." is not a/],
        ['an indented line before any other', 'bump: patch\n\n### Fixed\n\n  One.\n', /"One\." is not a/],
    ]) {
        test(`is refused with ${why}`, () => {
            assert.throws(() => parseEntry('a.md', text), message);
        });
    }

    test('is any markdown file but the README', () => {
        assert.deepEqual(['a.md', 'README.md', '.gitkeep'].filter(isEntry), ['a.md']);
    });
});

describe('a release', () => {
    const entries = [parseEntry('a.md', FIXED), parseEntry('b.md', ADDED)];

    test('takes the largest step any entry asks for', () => {
        const step = (...bumps) =>
            nextVersion(
                '1.2.3',
                bumps.map((bump) => ({ bump })),
            );
        assert.equal(step('patch', 'none'), '1.2.4');
        assert.equal(step('patch', 'minor'), '1.3.0');
        assert.equal(step('major', 'minor'), '2.0.0');
        assert.equal(step('none'), undefined);
        assert.equal(step(), undefined);
    });

    test('gathers the lines of each section in a fixed order', () => {
        assert.equal(
            renderRelease('1.1.0', '2026-12-20', entries),
            [
                '## 1.1.0 - 2026-12-20',
                '### Added',
                '- Something new.',
                '### Fixed',
                '- One thing.\n- Another thing\n  over two lines.\n- A third thing.',
            ].join('\n\n'),
        );
    });

    test('goes above the ones before it', () => {
        const changelog = addRelease(CHANGELOG, '## 1.1.0 - 2026-12-20\n\nNew.');
        assert.equal(
            changelog,
            '# Changelog\n\nWhat changed.\n\n## 1.1.0 - 2026-12-20\n\nNew.\n\n## 1.0.0 - 2026-06-05\n\nThe start.\n',
        );
        assert.equal(latestVersion(changelog), '1.1.0');
        assert.equal(notesOf(changelog, '1.1.0'), 'New.\n');
        assert.equal(notesOf(changelog, '1.0.0'), 'The start.\n');
        assert.throws(() => notesOf(changelog, '9.9.9'), /has no version 9\.9\.9/);
    });

    test('can be the first', () => {
        assert.equal(addRelease('# Changelog\n', '## 1.0.0 - 2026-06-05'), '# Changelog\n\n## 1.0.0 - 2026-06-05\n');
        assert.equal(latestVersion('# Changelog\n'), undefined);
    });
});

describe('the rule for a pull request', () => {
    const change = { before: '1.0.0', version: '1.0.0', lockVersions: [], latest: '1.0.0', entries: [], added: [] };
    const release = { ...change, version: '1.1.0', lockVersions: ['1.1.0', '1.1.0'], latest: '1.1.0' };

    test('a change adds an entry', () => {
        assert.deepEqual(changelogProblems({ ...change, added: ['a.md'] }), []);
        assert.match(changelogProblems(change)[0], /no file in changelog\.d/);
    });

    test('a release moves every version forward and leaves no entry behind', () => {
        assert.deepEqual(changelogProblems(release), []);
        assert.deepEqual(changelogProblems({ ...release, before: '0.9.9' }), []);
        assert.deepEqual(
            changelogProblems({
                ...release,
                before: '2.0.0',
                lockVersions: ['1.1.0', '1.0.0'],
                latest: '1.0.0',
                entries: ['a.md'],
            }),
            [
                'package.json: 1.1.0 is not newer than 2.0.0',
                'package-lock.json: does not say 1.1.0',
                'CHANGELOG.md: does not start with 1.1.0',
                'changelog.d: a.md belongs in the release',
            ],
        );
        assert.deepEqual(changelogProblems({ ...release, version: 'next' }), [
            'package.json: "next" is not a version like 2.1.0',
        ]);
    });
});

describe('the commands', () => {
    const project = async (t) => {
        const folder = await mkdtemp(path.join(tmpdir(), 'miku-changelog-'));
        t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }));
        const git = (...args) =>
            execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: folder });
        const write = (name, text) => writeFile(path.join(folder, name), text);
        await mkdir(path.join(folder, 'changelog.d'));
        await cp(path.join(root, '.prettierrc.json'), path.join(folder, '.prettierrc.json'));
        await write('package.json', '{\n  "name": "miku",\n  "version": "1.0.0"\n}\n');
        await write(
            'package-lock.json',
            '{\n  "version": "1.0.0",\n  "packages": {\n    "": { "version": "1.0.0" }\n  }\n}\n',
        );
        await write('CHANGELOG.md', CHANGELOG);
        await write('changelog.d/README.md', '# Entries\n');
        git('init', '--quiet', '--initial-branch=main');
        const commit = () => {
            git('add', '.');
            git('commit', '--quiet', '--message', 'change');
        };
        commit();
        const check = (base) => run(process.execPath, [tool('check-changelog.js'), '--root', folder, '--base', base]);
        const cut = (...args) => run(process.execPath, [tool('release.js'), '--root', folder, ...args]);
        return { folder, write, commit, check, cut, read: (name) => readFile(path.join(folder, name), 'utf8') };
    };

    test('a change is checked, released, checked again and published', async (t) => {
        const { folder, write, commit, check, cut, read } = await project(t);
        await write('work.txt', 'done');
        commit();
        await assert.rejects(
            check('HEAD^'),
            ({ code, stderr }) => code === 1 && /no file in changelog\.d/.test(stderr),
        );
        await assert.rejects(cut(), ({ code, stderr }) => code === 1 && /Nothing to release/.test(stderr));

        await write('changelog.d/fixed.md', FIXED);
        await write('changelog.d/tests.md', 'bump: none\n\nOnly tests.\n');
        commit();
        assert.match((await check('HEAD^')).stdout, /covers this change/);

        assert.match((await cut('--date', '2026-12-20')).stdout, /Version 1\.0\.1 is ready/);
        assert.deepEqual(await readdir(path.join(folder, 'changelog.d')), ['README.md']);
        assert.equal(JSON.parse(await read('package.json')).version, '1.0.1');
        commit();
        assert.match((await check('HEAD^')).stdout, /covers this change/);

        const { stdout } = await run(process.execPath, [
            tool('release-notes.js'),
            'v1.0.1',
            '--file',
            path.join(folder, 'CHANGELOG.md'),
        ]);
        assert.equal(stdout, '### Fixed\n\n- One thing.\n- Another thing\n  over two lines.\n');
    });

    test('a broken entry is named', async (t) => {
        const { write, commit, check } = await project(t);
        await write('changelog.d/broken.md', 'nothing\n');
        commit();
        await assert.rejects(check('HEAD^'), ({ stderr }) =>
            stderr.startsWith('changelog.d/broken.md: the first line'),
        );
    });
});

test('every entry waiting for a release can be read', async () => {
    for (const { name, bump } of await readEntries(root)) assert.ok(bump, name);
});
