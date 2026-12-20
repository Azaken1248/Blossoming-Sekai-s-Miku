import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { notesOf } from './changelog.js';

const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { file: { type: 'string', default: 'CHANGELOG.md' } },
});

process.stdout.write(notesOf(await readFile(values.file, 'utf8'), positionals[0].replace(/^v/, '')));
