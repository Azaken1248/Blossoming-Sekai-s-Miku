import { parseArgs } from 'node:util';
import { gateChecks, renderGate } from './scale/gate.js';
import { readOutput } from './scale/progress.js';

const { values } = parseArgs({ options: { out: { type: 'string' } } });
if (!values.out) throw new Error('usage: npm run scale:gate -- --out DIRECTORY');

const output = await readOutput(values.out);
const checks = gateChecks(output);
console.log(renderGate(checks, output.load));
if (!checks.every((item) => item.ok)) process.exitCode = 1;
