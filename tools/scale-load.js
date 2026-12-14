import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import autocannon from 'autocannon';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import User from '../DB/Schemas/user.ts';
import { allocatorEnv, allocatorName } from '../Runtime/allocator.cjs';
import { scratchDatabase } from './scale/guard.js';
import { STUB_GUILD_ID } from './scale/discordStub.js';
import {
    apiCommand,
    createLoadRecord,
    createRssSampler,
    LIMITS,
    levelsFrom,
    MEMORY_SAMPLE_MS,
    mixFor,
    onStopSignal,
    probesFor,
    ramp,
    stopChild,
    stopRun,
    summaryOf,
} from './scale/load.js';
import { createOutput } from './scale/progress.js';
import { migrateScratch } from './scale/migrate.js';

const { values } = parseArgs({
    options: {
        uri: { type: 'string' },
        out: { type: 'string' },
        port: { type: 'string', default: '2097' },
        workers: { type: 'string', default: '3' },
        'api-cpus': { type: 'string' },
        levels: { type: 'string', default: '8,16,32,64,128,256' },
        seconds: { type: 'string', default: '30' },
        'probe-connections': { type: 'string', default: '32' },
        'probe-seconds': { type: 'string', default: '15' },
        threads: { type: 'string', default: '1' },
        'latency-ms': { type: 'string', default: String(LIMITS.latencyMs) },
        'memory-seconds': { type: 'string', default: String(MEMORY_SAMPLE_MS / 1000) },
    },
});

const redis = process.env.SCALE_REDIS_URL;
if (!values.uri || !values.out || !redis) {
    throw new Error(
        'usage: SCALE_REDIS_URL=redis://... npm run scale:load -- --uri mongodb://127.0.0.1:PORT/sekai_scale --out DIRECTORY',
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
const ALLOCATOR = allocatorEnv(process.env);
const BLANK = Object.fromEntries([...keysIn('../.env.example'), ...keysIn('../.env')].map((name) => [name, '']));
const GUILD = Object.fromEntries(Object.entries(process.env).filter(([name]) => GUILD_VARIABLE.test(name)));

await mongoose.connect(values.uri);
await migrateScratch(mongoose.connection.db);
const members = await User.estimatedDocumentCount();
await mongoose.disconnect();
if (members === 0) throw new Error('the scratch database has no members; run npm run scale:run first');

const script = fileURLToPath(new URL('../API/api.js', import.meta.url));
const stubs = new URL('scale/stubPreload.js', import.meta.url).href;
const [command, ...args] = apiCommand(process.execPath, ['--import', stubs, script], values['api-cpus']);
const api = spawn(command, args, {
    env: {
        ...process.env,
        ...BLANK,
        ...GUILD,
        ...ALLOCATOR,
        NODE_ENV: 'production',
        MONGO_URI: values.uri,
        PORT: values.port,
        HOST: '127.0.0.1',
        READ_ACCESS: 'public',
        RATE_LIMIT_READS: '100000000',
        RATE_LIMIT_WRITES: '100000000',
        LOG_LEVEL: 'warn',
        REDIS_URL: redis,
        API_WORKERS: values.workers,
        BOT_TOKEN: 'scale-stub',
        GUILD_ID: STUB_GUILD_ID,
    },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
});
const rss = createRssSampler(api.pid, (file) => readFile(file, 'utf8'));
const record = createLoadRecord(
    {
        members,
        workers: Number(values.workers),
        memorySeconds: Number(values['memory-seconds']),
        allocator: allocatorName({ ...process.env, ...ALLOCATOR }),
    },
    (value) => output.named('load', value),
);
onStopSignal(process, stopRun, { record, sampler: rss, child: api, log, exit: process.exit });
await once(api, 'message', { signal: AbortSignal.timeout(START_MS) });
log({ event: 'scale.load_ready', members, pid: api.pid });

const sampling = setInterval(
    () => void rss.sample().then(() => record.memory(rss)),
    Number(values['memory-seconds']) * 1000,
);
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
        measure: async (connections) => {
            rss.phase(`mixed load, ${String(connections)} connections`);
            const row = await hit(connections, values.seconds, { requests: mixFor(members, 600) });
            await rss.sample();
            return row;
        },
        limits: { ...LIMITS, latencyMs: Number(values['latency-ms']) },
        report: (row) => {
            log({ event: 'scale.load_level', ...row });
            return record.level(row, rss);
        },
    });
    await record.mix(mix, rss);
    for (const [name, requests] of Object.entries(probesFor(members))) {
        rss.phase(name);
        const row = await hit(Number(values['probe-connections']), values['probe-seconds'], { requests });
        await rss.sample();
        log({ event: 'scale.load_probe', name, ...row });
        await record.probe(name, row, rss);
    }
    rss.phase('after the probes');
    await rss.sample();
    await record.finish(rss);
    log({ event: 'scale.load_done', sustained: mix.sustained });
} finally {
    clearInterval(sampling);
    await stopChild(api);
}
