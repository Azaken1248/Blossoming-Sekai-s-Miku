import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import path from 'node:path';
import { startDatabase } from '../support/database.js';

const root = path.resolve(import.meta.dirname, '../..');
const SIGNALS_WORK = process.platform !== 'win32';

const freePort = () =>
    new Promise((resolve) => {
        const server = createServer().listen(0, '127.0.0.1', () => {
            const { port } = server.address();
            server.close(() => resolve(port));
        });
    });

const boot = (script, env) => {
    const child = spawn(process.execPath, [path.join(root, script)], {
        cwd: root,
        env: { ...process.env, NODE_ENV: 'production', LOG_LEVEL: 'info', SENTRY_DSN: '', ...env },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    const lines = [];
    const waiting = [];
    let buffer = '';
    child.stdout.on('data', (chunk) => {
        buffer += chunk;
        const parts = buffer.split('\n');
        buffer = parts.pop();
        for (const part of parts.filter(Boolean)) {
            lines.push(JSON.parse(part));
            for (const wait of [...waiting]) wait();
        }
    });
    const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
    const until = (event) =>
        new Promise((resolve, reject) => {
            const check = () => {
                const found = lines.find((line) => line.event === event);
                if (found) {
                    waiting.splice(waiting.indexOf(check), 1);
                    resolve(found);
                }
            };
            waiting.push(check);
            check();
            void exited.then((code) => reject(new Error(`exited ${String(code)} before ${event}`)));
        });
    return { child, lines, exited, until, events: () => lines.map((line) => line.event) };
};

let database;

before(async () => {
    database = await startDatabase('sekai_smoke');
});

after(() => database.stop());

describe('the API process', () => {
    test('waits for the database, answers health, and stops cleanly on SIGTERM', { timeout: 60_000 }, async () => {
        const port = await freePort();
        const api = boot('API/api.js', {
            MONGO_URI: database.uri,
            PORT: String(port),
            HOST: '127.0.0.1',
            API_KEY: 'k'.repeat(40),
        });
        await api.until('startup.ready');
        assert.deepEqual(api.events().slice(0, 3), ['startup.begin', 'db.connected', 'startup.ready']);

        const live = await fetch(`http://127.0.0.1:${String(port)}/health/live`);
        const ready = await fetch(`http://127.0.0.1:${String(port)}/health/ready`);
        assert.deepEqual([live.status, ready.status], [200, 200]);
        assert.deepEqual((await ready.json()).checks, { database: true });
        const landing = await fetch(`http://127.0.0.1:${String(port)}/`);
        assert.equal(landing.status, 200);
        assert.ok(landing.headers.get('x-request-id'));
        await api.until('http.request');

        if (!SIGNALS_WORK) {
            api.child.kill();
            await api.exited;
            return;
        }
        api.child.kill('SIGTERM');
        assert.equal(await api.exited, 0);
        assert.deepEqual(
            api.lines.filter((line) => line.event === 'shutdown.step').map((line) => line.step),
            ['http', 'database'],
        );
        assert.ok(api.lines.every((line) => line.service === 'api'));
    });
});

describe('the bot process', () => {
    test('connects the database and opens health before logging in', { timeout: 90_000 }, async () => {
        const bot = boot('bot.js', {
            MONGO_URI: database.uri,
            BOT_TOKEN: 'smoke-test-token-that-discord-refuses',
            GUILD_ID: '100000000000000001',
            BOT_HEALTH_PORT: String(await freePort()),
        });
        const code = await bot.exited;
        assert.equal(code, 1);
        assert.deepEqual(bot.events().slice(0, 3), ['startup.begin', 'db.connected', 'health.listening']);
        assert.deepEqual(
            bot.lines.filter((line) => line.level === 'fatal').map((line) => line.event),
            ['startup.login_failed'],
        );
        assert.ok(!JSON.stringify(bot.lines).includes('smoke-test-token'));
    });
});
