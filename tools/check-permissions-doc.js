import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import * as prettier from 'prettier';
import { renderPermissions } from './permissionsDoc.js';

const COMMITTED = fileURLToPath(new URL('../PERMISSIONS.md', import.meta.url));
const { values } = parseArgs({
    options: { update: { type: 'boolean', default: false }, file: { type: 'string', default: COMMITTED } },
});

const options = { ...(await prettier.resolveConfig(COMMITTED)), filepath: COMMITTED };
const expected = await prettier.format(renderPermissions(), options);
const current = await readFile(values.file, 'utf8').catch(() => '');

if (values.update) {
    await writeFile(values.file, expected);
    console.log('PERMISSIONS.md written from the permission tables');
} else if (current !== expected) {
    console.error('PERMISSIONS.md does not match the permission tables; run npm run docs:permissions');
    process.exitCode = 1;
} else {
    console.log('PERMISSIONS.md matches the permission tables');
}
