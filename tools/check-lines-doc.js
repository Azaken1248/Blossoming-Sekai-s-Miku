import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import * as prettier from 'prettier';
import { renderLines } from './linesDoc.js';

const COMMITTED = fileURLToPath(new URL('../docs/functional/lines.md', import.meta.url));
const { values } = parseArgs({
    options: { update: { type: 'boolean', default: false }, file: { type: 'string', default: COMMITTED } },
});

const options = { ...(await prettier.resolveConfig(COMMITTED)), filepath: COMMITTED };
const expected = await prettier.format(renderLines(), options);
const current = await readFile(values.file, 'utf8').catch(() => '');

if (values.update) {
    await writeFile(values.file, expected);
    console.log('Lines page written from Config/lines/');
} else if (current !== expected) {
    console.error('Lines page does not match Config/lines/; run npm run docs:lines');
    process.exitCode = 1;
} else {
    console.log('Lines page matches Config/lines/');
}
