import cluster from 'node:cluster';
import { once } from 'node:events';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import autocannon from 'autocannon';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import User from '../DB/Schemas/user.ts';

const { values } = parseArgs({
    options: {
        workers: { type: 'string', default: '1,2,4,8' },
        seconds: { type: 'string', default: '10' },
        threads: { type: 'string', default: '4' },
        connections: { type: 'string', default: '100' },
        members: { type: 'string', default: '1000' },
        port: { type: 'string', default: '2099' },
        redis: { type: 'string', default: process.env.REDIS_TEST_URL },
    },
});

const PORT = values.port;
const ROUTES = ['/health/live', '/api/v1/users?limit=20', '/api/v1/analytics/stats'];
const START_MS = 60_000;
const GUILD_VARIABLE =
    /^(LOG_CHANNEL_ID|REMINDER_CHANNEL_ID|APPROVAL_CHANNEL_ID|OWNER_ROLE_ID|MANAGER_ROLE_IDS|ADMIN_USER_IDS|ROLE_ID_\w+)$/;

const keysIn = (name) => {
    const found = {};
    dotenv.config({ path: fileURLToPath(new URL(name, import.meta.url)), processEnv: found, quiet: true });
    return Object.keys(found);
};
const BLANK = Object.fromEntries([...keysIn('../.env.example'), ...keysIn('../.env')].map((name) => [name, '']));
const GUILD = Object.fromEntries(Object.entries(process.env).filter(([name]) => GUILD_VARIABLE.test(name)));

cluster.schedulingPolicy = cluster.SCHED_RR;

const server = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
    instanceOpts: [{ launchTimeout: START_MS }],
});
const uri = server.getUri('sekai_load');
await mongoose.connect(uri);
await User.init();
await User.collection.insertMany(
    Array.from({ length: Number(values.members) }, (_, index) => ({
        discordId: String(100000000000000000n + BigInt(index)),
        username: `member${String(index)}`,
        strikes: index % 3,
        isOnHiatus: false,
        joinedAt: new Date(Date.UTC(2026, 0, 1) + index * 60_000),
    })),
);
await mongoose.disconnect();

const environment = (instance) => ({
    ...process.env,
    ...BLANK,
    ...GUILD,
    NODE_ENV: 'production',
    MONGO_URI: uri,
    PORT,
    HOST: '127.0.0.1',
    READ_ACCESS: 'public',
    RATE_LIMIT_READS: '100000000',
    RATE_LIMIT_WRITES: '100000000',
    LOG_LEVEL: 'silent',
    REDIS_URL: values.redis,
    exec_mode: 'cluster_mode',
    NODE_APP_INSTANCE: String(instance),
});

const start = async (count) => {
    cluster.setupPrimary({ exec: fileURLToPath(new URL('../API/api.js', import.meta.url)), execArgv: [] });
    const workers = Array.from({ length: count }, (_, instance) => cluster.fork(environment(instance)));
    await Promise.all(workers.map((worker) => once(worker, 'message', { signal: AbortSignal.timeout(START_MS) })));
    return workers;
};

const stop = (workers) =>
    Promise.all(
        workers.map((worker) => {
            const exited = once(worker, 'exit');
            worker.kill('SIGTERM');
            return exited;
        }),
    );

const measure = async (path) => {
    const result = await autocannon({
        url: `http://127.0.0.1:${PORT}${path}`,
        connections: Number(values.connections),
        duration: Number(values.seconds),
        workers: Number(values.threads),
    });
    return {
        path,
        rps: Math.round(result.requests.average),
        p50: result.latency.p50,
        p99: result.latency.p99,
        failed: result.non2xx + result.errors + result.timeouts,
        codes: Object.keys(result.statusCodeStats).join(' '),
    };
};

const rows = [];
try {
    for (const count of values.workers.split(',').map(Number)) {
        const workers = await start(count);
        for (const path of ROUTES) rows.push({ workers: count, ...(await measure(path)) });
        await stop(workers);
    }
} finally {
    await server.stop();
}

console.log(
    `cores ${String(os.availableParallelism())}, ${values.seconds}s per run, ${values.connections} connections from ${values.threads} load threads`,
);
console.table(rows);
