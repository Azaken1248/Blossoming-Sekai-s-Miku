import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import * as prettier from 'prettier';
import { renderPermissions } from './permissionsDoc.js';

const FILE = 'PERMISSIONS.md';
const { values } = parseArgs({ options: { update: { type: 'boolean', default: false } } });

const options = { ...(await prettier.resolveConfig(FILE)), filepath: FILE };
const expected = await prettier.format(renderPermissions(), options);

if (values.update) {
    await writeFile(FILE, expected);
    console.log(`${FILE} written from the permission tables`);
} else if ((await readFile(FILE, 'utf8')) !== expected) {
    console.error(`${FILE} does not match the permission tables; run npm run docs:permissions`);
    process.exitCode = 1;
} else {
    console.log(`${FILE} matches the permission tables`);
}
