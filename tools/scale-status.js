import { execFile } from 'node:child_process';
import { statfs } from 'node:fs/promises';
import { parseArgs, promisify } from 'node:util';
import { readOutput } from './scale/progress.js';
import { containerStats, describeStatus } from './scale/status.js';

const { values } = parseArgs({
    options: {
        out: { type: 'string' },
        container: { type: 'string', default: 'sekai-scale-mongo' },
    },
});
if (!values.out) throw new Error('usage: npm run scale:status -- --out DIRECTORY');

const isAlive = (pid) => {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
};

const free = await statfs(values.out)
    .then(({ bavail, bsize }) => bavail * bsize)
    .catch(() => null);
const container = await containerStats(promisify(execFile), values.container);
const { state, results } = await readOutput(values.out);

console.log(
    describeStatus({
        state,
        results,
        now: Date.now(),
        alive: state ? isAlive(state.pid) : false,
        freeBytes: free,
        container,
    }).join('\n'),
);
