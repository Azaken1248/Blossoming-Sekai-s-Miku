import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import { createServer } from 'node:net';
import path from 'node:path';
import { randomInt } from 'node:crypto';
import { startDatabase } from '../support/database.js';
import { needsRedis, REDIS_TEST_URL } from '../support/redis.js';

const root = path.resolve(import.meta.dirname, '../..');
const SIGNALS_WORK = process.platform !== 'win32';
const READS = 6;

const freePort = () =>
    new Promise((resolve) => {
        const server = createServer().listen(0, '127.0.0.1', () => {
            const { port } = server.address();
            server.close(() => resolve(port));
        });
    });

const get = (port, client) =>
    new Promise((resolve, reject) => {
        http.get(
            { host: '127.0.0.1', port, path: '/', agent: false, headers: { 'X-Forwarded-For': client } },
            (res) => {
                res.resume();
                res.on('end', () => resolve(res.statusCode));
            },
        ).on('error', reject);
    });

const boot = (env) => {
    const child = spawn(process.execPath, [path.join(root, 'API/api.js')], {
        cwd: root,
        env: { ...process.env, NODE_ENV: 'production', LOG_LEVEL: 'info', SENTRY_DSN: '', ...env },
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    const lines = [];
    let buffer = '';
    child.stdout.on('data', (chunk) => {
        buffer += chunk;
        const parts = buffer.split('\n');
        buffer = parts.pop();
        for (const part of parts.filter(Boolean)) lines.push(JSON.parse(part));
    });
    running.push(child);
    const count = (event) => lines.filter((line) => line.event === event).length;
    const until = async (check) => {
        for (let tries = 0; tries < 600 && !check(); tries += 1)
            await new Promise((resolve) => setTimeout(resolve, 50));
        assert.ok(check(), JSON.stringify(lines.map((line) => line.event)));
    };
    return { child, lines, count, until, exited: once(child, 'exit') };
};

let database;
const running = [];

before(async () => {
    database = await startDatabase('sekai_workers');
});

after(async () => {
    for (const child of running) if (child.exitCode === null) child.kill('SIGKILL');
    await database.stop();
});

test(
    'the API starts its own workers, tells pm2 once all listen, shares one limit, reloads one at a time and stops cleanly',
    { skip: needsRedis, timeout: 120_000 },
    async () => {
        const port = await freePort();
        const api = boot({
            MONGO_URI: database.uri,
            PORT: String(port),
            HOST: '127.0.0.1',
            API_WORKERS: '2',
            REDIS_URL: REDIS_TEST_URL,
            READ_ACCESS: 'public',
            RATE_LIMIT_READS: String(READS),
        });
        const [message] = await once(api.child, 'message');
        assert.equal(message, 'ready');
        assert.deepEqual(
            [api.count('cluster.starting'), api.count('startup.ready'), api.count('cluster.ready')],
            [1, 2, 1],
        );
        await api.until(() => api.count('auth.status') === 1);
        assert.ok(api.lines.every((line) => line.service === 'api'));

        const client = `10.${String(randomInt(256))}.${String(randomInt(256))}.${String(randomInt(1, 255))}`;
        const statuses = [];
        for (let call = 0; call < READS + 2; call += 1) statuses.push(await get(port, client));
        assert.deepEqual(statuses, [...Array(READS).fill(200), 429, 429]);

        if (!SIGNALS_WORK) {
            api.child.kill();
            await api.exited;
            return;
        }

        const agent = new http.Agent({ keepAlive: true, maxSockets: 8 });
        const failures = [];
        let served = 0;
        let busy = true;
        const traffic = Array.from({ length: 8 }, async () => {
            while (busy) {
                await new Promise((resolve) => {
                    http.get({ host: '127.0.0.1', port, path: '/health/live', agent }, (res) => {
                        res.resume();
                        res.on('close', resolve);
                        served += 1;
                    }).on('error', (error) => {
                        failures.push(error.code);
                        resolve();
                    });
                });
            }
        });
        const started = performance.now();
        api.child.kill('SIGHUP');
        await api.until(() => api.count('cluster.reloaded') === 1);
        const reloadMs = performance.now() - started;
        busy = false;
        await Promise.all(traffic);
        agent.destroy();
        assert.deepEqual(failures, []);
        assert.ok(served > 100, String(served));
        assert.ok(reloadMs < 8_000, String(reloadMs));
        assert.equal(api.count('shutdown.timed_out'), 0);
        assert.equal(api.count('startup.ready'), 4);
        assert.equal(api.count('cluster.worker_exited'), 0);
        assert.equal(await get(port, client), 429);

        api.child.kill('SIGTERM');
        const [code] = await api.exited;
        assert.equal(code, 0);
        const steps = api.lines.filter((line) => line.event === 'shutdown.step').map((line) => line.step);
        assert.equal(steps.filter((step) => step === 'database').length, 4);
        assert.equal(steps.at(-1), 'workers');
        assert.equal(api.count('shutdown.forced'), 0);
    },
);
