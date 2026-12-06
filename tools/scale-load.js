import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import autocannon from 'autocannon';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import User from '../DB/Schemas/user.ts';
import { scratchDatabase } from './scale/guard.js';
import { apiCommand, createRssSampler, LIMITS, levelsFrom, mixFor, probesFor, ramp, summaryOf } from './scale/load.js';
import { createOutput } from './scale/progress.js';

const { values } = parseArgs({
    options: {
        uri: { type: 'string' },
        out: { type: 'string' },
        redis: { type: 'string' },
        port: { type: 'string', default: '2097' },
        workers: { type: 'string', default: '3' },
        'api-cpus': { type: 'string' },
        levels: { type: 'string', default: '8,16,32,64,128,256' },
        seconds: { type: 'string', default: '30' },
        'probe-connections': { type: 'string', default: '32' },
        'probe-seconds': { type: 'string', default: '15' },
        threads: { type: 'string', default: '1' },
        'latency-ms': { type: 'string', default: String(LIMITS.latencyMs) },
    },
});

if (!values.uri || !values.out || !values.redis) {
    throw new Error(
        'usage: npm run scale:load -- --uri mongodb://127.0.0.1:PORT/sekai_scale --redis redis://... --out DIRECTORY',
    );
}
scratchDatabase(values.uri);
const START_MS = 120_000;
const log = (fields) => console.log(JSON.stringify({ at: new Date().toISOString(), ...fields }));
const output = createOutput(values.out);
const GUILD_VARIABLE =
    /^(LOG_CHANNEL_ID|REMINDER_CHANNEL_ID|APPROVAL_CHANNEL_ID|OWNER_ROLE_ID|MANAGER_ROLE_IDS|ADMIN_USER_IDS|ROLE_ID_\w+)$/;
const keysIn = (name) => {
    const found = {};
    dotenv.config({ path: fileURLToPath(new URL(name, import.meta.url)), processEnv: found, quiet: true });
    return Object.keys(found);
};
const BLANK = Object.fromEntries([...keysIn('../.env.example'), ...keysIn('../.env')].map((name) => [name, '']));
const GUILD = Object.fromEntries(Object.entries(process.env).filter(([name]) => GUILD_VARIABLE.test(name)));

await mongoose.connect(values.uri);
const members = await User.estimatedDocumentCount();
await mongoose.disconnect();
if (members === 0) throw new Error('the scratch database has no members; run npm run scale:run first');

const script = fileURLToPath(new URL('../API/api.js', import.meta.url));
const [command, ...args] = apiCommand(process.execPath, script, values['api-cpus']);
const api = spawn(command, args, {
    env: {
        ...process.env,
        ...BLANK,
        ...GUILD,
        NODE_ENV: 'production',
        MONGO_URI: values.uri,
        PORT: values.port,
        HOST: '127.0.0.1',
        READ_ACCESS: 'public',
        RATE_LIMIT_READS: '100000000',
        RATE_LIMIT_WRITES: '100000000',
        LOG_LEVEL: 'warn',
        REDIS_URL: values.redis,
        API_WORKERS: values.workers,
    },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
});
await once(api, 'message', { signal: AbortSignal.timeout(START_MS) });
log({ event: 'scale.load_ready', members, pid: api.pid });

const rss = createRssSampler(api.pid, (file) => readFile(file, 'utf8'));
const sampling = setInterval(() => void rss.sample(), 1000);
const base = `http://127.0.0.1:${values.port}`;
const hit = async (connections, seconds, options) =>
    summaryOf(
        await autocannon({
            url: base,
            connections,
            duration: Number(seconds),
            workers: Number(values.threads),
            ...options,
        }),
    );

try {
    const mix = await ramp({
        levels: levelsFrom(values.levels),
        measure: (connections) => hit(connections, values.seconds, { requests: mixFor(members, 600) }),
        limits: { ...LIMITS, latencyMs: Number(values['latency-ms']) },
        report: (row) => log({ event: 'scale.load_level', ...row }),
    });
    const probes = {};
    for (const [name, requests] of Object.entries(probesFor(members))) {
        probes[name] = await hit(Number(values['probe-connections']), values['probe-seconds'], { requests });
        log({ event: 'scale.load_probe', name, ...probes[name] });
    }
    await rss.sample();
    await output.named('load', { members, workers: Number(values.workers), mix, probes, workerRssMiB: rss.peaks() });
    log({ event: 'scale.load_done', sustained: mix.sustained });
} finally {
    clearInterval(sampling);
    const exited = once(api, 'exit');
    api.kill('SIGTERM');
    await exited;
}
