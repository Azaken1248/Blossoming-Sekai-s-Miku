import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import * as prettier from 'prettier';
import { addRelease, nextVersion, renderRelease } from './changelog.js';
import { readEntries } from './changelogFiles.js';

const { values } = parseArgs({
    options: {
        date: { type: 'string', default: new Date().toISOString().slice(0, 10) },
        root: { type: 'string', default: process.cwd() },
    },
});

const at = (name) => path.join(values.root, name);
const readJson = async (name) => JSON.parse(await readFile(at(name), 'utf8'));
const writeJson = (name, content) => writeFile(at(name), `${JSON.stringify(content, null, 2)}\n`);

const manifest = await readJson('package.json');
const entries = await readEntries(values.root);
const version = nextVersion(manifest.version, entries);

if (version === undefined) {
    console.error('Nothing to release: changelog.d holds no change');
    process.exitCode = 1;
} else {
    const lock = await readJson('package-lock.json');
    const changelog = addRelease(
        await readFile(at('CHANGELOG.md'), 'utf8'),
        renderRelease(version, values.date, entries),
    );
    const style = { ...(await prettier.resolveConfig(at('CHANGELOG.md'))), parser: 'markdown' };
    await writeFile(at('CHANGELOG.md'), await prettier.format(changelog, style));
    await writeJson('package.json', { ...manifest, version });
    lock.version = version;
    lock.packages[''].version = version;
    await writeJson('package-lock.json', lock);
    await Promise.all(entries.map(({ file }) => rm(file)));
    console.log(`Version ${version} is ready: read CHANGELOG.md, then commit it as "release ${version}"`);
}
