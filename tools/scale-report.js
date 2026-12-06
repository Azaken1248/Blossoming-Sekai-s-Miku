import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { readOutput } from './scale/progress.js';
import { renderReport } from './scale/report.js';

const { values } = parseArgs({ options: { out: { type: 'string' } } });
if (!values.out) throw new Error('usage: npm run scale:report -- --out DIRECTORY');

const file = path.join(values.out, 'report.md');
await writeFile(file, renderReport(await readOutput(values.out)));
console.log(`Wrote ${file}`);
