import { execFile } from 'node:child_process';
import { statfs } from 'node:fs/promises';
import { parseArgs, promisify } from 'node:util';
import mongoose from 'mongoose';
import { scratchDatabase } from './scale/guard.js';
import { readOutput } from './scale/progress.js';
import { containerStats, currentOperations, describeStatus } from './scale/status.js';

const { values } = parseArgs({
    options: {
        out: { type: 'string' },
        uri: { type: 'string' },
        container: { type: 'string', default: 'sekai-scale-mongo' },
    },
});
if (!values.out)
    throw new Error('usage: npm run scale:status -- --out DIRECTORY [--uri mongodb://127.0.0.1:PORT/sekai_scale]');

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
if (values.uri) scratchDatabase(values.uri);
const operations = values.uri
    ? await currentOperations(
          await mongoose.createConnection(values.uri, { serverSelectionTimeoutMS: 5000 }).asPromise(),
      )
    : [];

console.log(
    describeStatus({
        state,
        results,
        now: Date.now(),
        alive: state ? isAlive(state.pid) : false,
        freeBytes: free,
        container,
        operations,
    }).join('\n'),
);
