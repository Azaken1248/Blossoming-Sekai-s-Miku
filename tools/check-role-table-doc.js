import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import * as prettier from 'prettier';
import { renderRoleTable } from './roleTableDoc.js';

const COMMITTED = fileURLToPath(new URL('../docs/functional/role-table.md', import.meta.url));
const { values } = parseArgs({
    options: { update: { type: 'boolean', default: false }, file: { type: 'string', default: COMMITTED } },
});

const options = { ...(await prettier.resolveConfig(COMMITTED)), filepath: COMMITTED };
const expected = await prettier.format(renderRoleTable(), options);
const current = await readFile(values.file, 'utf8').catch(() => '');

if (values.update) {
    await writeFile(values.file, expected);
    console.log('Role table page written from Config/roleTable.ts');
} else if (current !== expected) {
    console.error('Role table page does not match Config/roleTable.ts; run npm run docs:roles');
    process.exitCode = 1;
} else {
    console.log('Role table page matches Config/roleTable.ts');
}
