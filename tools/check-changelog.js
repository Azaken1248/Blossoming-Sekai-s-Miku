import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { changelogProblems, isEntry, latestVersion } from './changelog.js';
import { readEntries, versionsIn } from './changelogFiles.js';

const { values } = parseArgs({
    options: { base: { type: 'string', default: 'origin/main' }, root: { type: 'string', default: process.cwd() } },
});

const git = (...args) => execFileSync('git', args, { cwd: values.root, encoding: 'utf8' });
const read = (name) => readFile(path.join(values.root, name), 'utf8');

const check = async () => {
    const changed = git('diff', '--name-only', '--diff-filter=AM', `${values.base}...HEAD`, '--', 'changelog.d');
    return changelogProblems({
        before: JSON.parse(git('show', `${values.base}:package.json`)).version,
        version: JSON.parse(await read('package.json')).version,
        lockVersions: versionsIn(JSON.parse(await read('package-lock.json'))),
        latest: latestVersion(await read('CHANGELOG.md')),
        entries: (await readEntries(values.root)).map(({ name }) => name),
        added: changed
            .split('\n')
            .filter((file) => file !== '')
            .filter((file) => isEntry(path.basename(file))),
    });
};

const problems = await check().catch((error) => [error.message]);
if (problems.length > 0) {
    console.error(problems.join('\n'));
    process.exitCode = 1;
} else {
    console.log('The changelog covers this change');
}
