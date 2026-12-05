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
            ['http', 'rate limits', 'database'],
        );
        assert.ok(api.lines.every((line) => line.service === 'api'));
    });
});

describe('the API on a port another process holds', () => {
    test('exits 1 with the listen error instead of saying it is ready', { timeout: 60_000 }, async () => {
        const holder = createServer().listen(0, '127.0.0.1');
        await new Promise((resolve) => holder.once('listening', resolve));
        try {
            const api = boot('API/api.js', {
                MONGO_URI: database.uri,
                PORT: String(holder.address().port),
                HOST: '127.0.0.1',
            });
            assert.equal(await api.exited, 1);
            assert.ok(!api.events().includes('startup.ready'));
            const [crash] = api.lines.filter((line) => line.level === 'fatal');
            assert.deepEqual([crash.event, crash.err.code], ['process.crashed', 'EADDRINUSE']);
        } finally {
            holder.close();
        }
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

describe('npm run keys', () => {
    const keys = (...args) =>
        new Promise((resolve) => {
            const child = spawn(process.execPath, [path.join(root, 'scripts/apiKeys.js'), ...args], {
                cwd: root,
                env: { ...process.env, MONGO_URI: database.uri, LOG_LEVEL: 'silent', SENTRY_DSN: '' },
                stdio: ['ignore', 'pipe', 'pipe'],
            });
            let out = '';
            let err = '';
            child.stdout.on('data', (chunk) => {
                out += chunk;
            });
            child.stderr.on('data', (chunk) => {
                err += chunk;
            });
            child.on('exit', (code) => resolve({ code, out, err }));
        });

    test('creates, lists and revokes a key against the database', { timeout: 60_000 }, async () => {
        const created = await keys('create', '--name', 'smoke', '--scopes', 'read');
        assert.equal(created.code, 0, created.err);
        const [, id] = /^Created key ([0-9a-f]{24}) {2}smoke {2}read/m.exec(created.out);
        assert.match(created.out, new RegExp(`^miku_${id}_[A-Za-z0-9_-]{43}$`, 'm'));
        const listed = await keys('list');
        assert.match(
            listed.out,
            new RegExp(`^${id} {2}smoke {2}read {2}created [0-9-]{10} {2}last used never {2}active$`, 'm'),
        );
        assert.ok(!listed.out.includes('miku_'));
        const revoked = await keys('revoke', id);
        assert.equal(revoked.code, 0);
        assert.match(revoked.out, /revoked \d{4}-\d{2}-\d{2}$/m);
        const again = await keys('revoke', id);
        assert.deepEqual([again.code, again.err.trim()], [1, 'No active key has that id.']);
    });
});
