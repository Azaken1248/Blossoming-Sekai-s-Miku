import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import * as prettier from 'prettier';
import { renderPages, renderSpec, SITE } from './apiDocs.js';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const { values } = parseArgs({
    options: { update: { type: 'boolean', default: false }, site: { type: 'string', default: path.join(REPO, SITE) } },
});

const formatted = async (name, text) =>
    prettier.format(text, { ...(await prettier.resolveConfig(path.join(REPO, SITE, name))), filepath: name });

const files = { 'openapi.json': await formatted('openapi.json', renderSpec()) };
for (const [name, text] of Object.entries(renderPages())) files[name] = await formatted(name, text);

const stale = [];
for (const [name, expected] of Object.entries(files)) {
    const file = path.join(values.site, name);
    if (values.update) {
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, expected);
    } else if ((await readFile(file, 'utf8').catch(() => '')) !== expected) {
        stale.push(name);
    }
}

if (values.update) {
    console.log(`API reference written: ${Object.keys(files).join(', ')}`);
} else if (stale.length > 0) {
    console.error(`API reference out of date: ${stale.join(', ')}; run npm run docs:api`);
    process.exitCode = 1;
} else {
    console.log('API reference matches the routes and schemas');
}
