import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { promisify } from 'node:util';
import { CRASH_FLUSH_MS, createCrashHandler, onCrash } from '../../Runtime/crash.ts';
import { close, createHealthServer, listen } from '../../Runtime/healthServer.ts';
import { logger } from '../../Runtime/logger.ts';
import { VERSION } from '../../Runtime/version.ts';
import { createShutdown, onSignals, SHUTDOWN_DEADLINE_MS } from '../../Runtime/shutdown.ts';
import { captureLogs } from '../support/logs.js';

const run = promisify(execFile);

const step = (name, calls, run = async () => {}) => ({
    name,
    run: async () => {
        calls.push(name);
        return run();
    },
});

describe('shutdown', () => {
    test('runs every step in order, flushes, and exits 0', async (t) => {
        const logs = captureLogs(t);
        const calls = [];
        const exits = [];
        const shutdown = createShutdown({
            logger,
            exit: (code) => exits.push(code),
            flush: async () => calls.push('flush'),
        });
        shutdown.add(step('http', calls));
        shutdown.add(step('database', calls));
        assert.equal(shutdown.stopping(), false);
        await shutdown.run('SIGTERM');
        assert.equal(shutdown.stopping(), true);
        assert.deepEqual(calls, ['http', 'database', 'flush']);
        assert.deepEqual(exits, [0]);
        assert.deepEqual(logs.events(), ['shutdown.started', 'shutdown.step', 'shutdown.step', 'shutdown.done']);
        assert.deepEqual(
            logs.lines.map((line) => line.step ?? line.reason ?? line.failed),
            ['SIGTERM', 'http', 'database', false],
        );
        assert.equal(SHUTDOWN_DEADLINE_MS, 10_000);
        const { ms } = logs.lines.at(-1);
        assert.ok(ms >= 0 && ms < 5_000, String(ms));
    });

    test('cancels its deadline once the steps finish, leaving no timer behind', async (t) => {
        captureLogs(t);
        const timers = () => process.getActiveResourcesInfo().filter((kind) => kind === 'Timeout').length;
        const before = timers();
        const shutdown = createShutdown({ logger, exit: () => {}, deadlineMs: 60_000 });
        shutdown.add(step('http', []));
        await shutdown.run('SIGTERM');
        assert.equal(timers(), before);
    });

    test('carries on after a failed step and exits 1', async (t) => {
        const logs = captureLogs(t);
        const calls = [];
        const exits = [];
        const shutdown = createShutdown({ logger, exit: (code) => exits.push(code) });
        shutdown.add(
            step('discord', calls, async () => {
                throw new Error('already destroyed');
            }),
        );
        shutdown.add(step('database', calls));
        await shutdown.run('SIGINT');
        assert.deepEqual(calls, ['discord', 'database']);
        assert.deepEqual(exits, [1]);
        assert.deepEqual(logs.errors(), [['shutdown.step_failed', 'Error: already destroyed']]);
        assert.equal(logs.lines.at(-1).failed, true);
    });

    test('gives up at the deadline and exits 1, ignoring a failed flush', async (t) => {
        const logs = captureLogs(t);
        const exits = [];
        const shutdown = createShutdown({
            logger,
            exit: (code) => exits.push(code),
            deadlineMs: 20,
            flush: async () => {
                throw new Error('flush failed');
            },
        });
        shutdown.add({ name: 'stuck', run: () => new Promise(() => {}) });
        await shutdown.run('SIGTERM');
        assert.deepEqual(exits, [1]);
        assert.deepEqual(logs.errors(), [['shutdown.timed_out']]);
        assert.equal(logs.lines.at(-1).deadlineMs, 20);
    });

    test('a second signal forces exit 1 at once', async (t) => {
        const logs = captureLogs(t);
        const exits = [];
        const shutdown = createShutdown({ logger, exit: (code) => exits.push(code), deadlineMs: 20 });
        shutdown.add({ name: 'slow', run: () => new Promise(() => {}) });
        const first = shutdown.run('SIGTERM');
        await shutdown.run('SIGINT');
        assert.deepEqual(exits, [1]);
        await first;
        assert.deepEqual(exits, [1, 1]);
        assert.ok(logs.events().includes('shutdown.forced'));
    });

    test('listens for SIGINT and SIGTERM, on the process by default', (t) => {
        const target = new EventEmitter();
        const reasons = [];
        onSignals({ run: async (reason) => reasons.push(reason) }, target);
        target.emit('SIGTERM');
        target.emit('SIGINT');
        assert.deepEqual(reasons, ['SIGTERM', 'SIGINT']);
        const on = t.mock.method(process, 'on', () => process);
        onSignals({ run: async () => {} });
        assert.deepEqual(
            on.mock.calls.map((call) => call.arguments[0]),
            ['SIGINT', 'SIGTERM'],
        );
    });
});

describe('crash handler', () => {
    test('logs fatal, reports, flushes and exits 1', async (t) => {
        const logs = captureLogs(t);
        const calls = [];
        const handle = createCrashHandler({
            logger,
            report: (error, context) => calls.push(['report', error.message, context]),
            flush: async (ms) => calls.push(['flush', ms]),
            exit: (code) => calls.push(['exit', code]),
        });
        await handle('uncaughtException', new Error('boom'));
        assert.deepEqual(calls, [
            ['report', 'boom', { event: 'process.crashed', kind: 'uncaughtException' }],
            ['flush', CRASH_FLUSH_MS],
            ['exit', 1],
        ]);
        assert.deepEqual(logs.errors(), [['process.crashed', 'Error: boom']]);
        assert.equal(logs.lines[0].kind, 'uncaughtException');
    });

    test('still exits when the flush fails', async (t) => {
        captureLogs(t);
        const exits = [];
        const handle = createCrashHandler({
            logger,
            report: () => {},
            flush: async () => {
                throw new Error('offline');
            },
            exit: (code) => exits.push(code),
        });
        await handle('unhandledRejection', 'reason');
        assert.deepEqual(exits, [1]);
    });

    test('routes both kinds of crash, on the process by default', (t) => {
        const target = new EventEmitter();
        const seen = [];
        onCrash(async (kind, err) => seen.push([kind, err]), target);
        target.emit('uncaughtException', 'a');
        target.emit('unhandledRejection', 'b');
        assert.deepEqual(seen, [
            ['uncaughtException', 'a'],
            ['unhandledRejection', 'b'],
        ]);
        const on = t.mock.method(process, 'on', () => process);
        onCrash(async () => {});
        assert.deepEqual(
            on.mock.calls.map((call) => call.arguments[0]),
            ['uncaughtException', 'unhandledRejection'],
        );
    });
});

describe('health server', () => {
    const start = async (report) => {
        const server = createHealthServer(report, () => 41.6);
        await listen(server, 0, '127.0.0.1');
        const base = `http://127.0.0.1:${String(server.address().port)}`;
        return { server, base };
    };

    test('answers live, ready and nothing else', async () => {
        let ready = true;
        const { server, base } = await start(() => ({ ready, checks: { discord: ready, database: true } }));
        const get = async (path, init) => {
            const response = await fetch(`${base}${path}`, init);
            assert.equal(response.headers.get('content-type'), 'application/json');
            return [response.status, response.headers.get('cache-control'), await response.text()];
        };
        assert.deepEqual(await get('/health/live'), [
            200,
            'no-store',
            `{"status":"ok","version":"${VERSION}","uptime":42}`,
        ]);
        assert.deepEqual(await get('/health/ready?x=1'), [
            200,
            'no-store',
            '{"status":"ok","checks":{"discord":true,"database":true}}',
        ]);
        ready = false;
        assert.deepEqual(await get('/health/ready'), [
            503,
            'no-store',
            '{"status":"unavailable","checks":{"discord":false,"database":true}}',
        ]);
        assert.deepEqual((await get('/health/live', { method: 'HEAD' })).slice(0, 2), [200, 'no-store']);
        assert.deepEqual(await get('/other'), [404, 'no-store', '{"status":"not found"}']);
        assert.deepEqual(await get('/health/live', { method: 'POST' }), [
            405,
            'no-store',
            '{"status":"method not allowed"}',
        ]);
        assert.equal(server.listenerCount('error'), 0);
        await close(server);
        await close(server);
    });

    test('does not keep the process alive by itself', { timeout: 20_000 }, async () => {
        const module = new URL('../../Runtime/healthServer.ts', import.meta.url).href;
        const script = [
            `const { createHealthServer, listen } = await import(${JSON.stringify(module)});`,
            `await listen(createHealthServer(() => ({ ready: true, checks: {} })), 0, '127.0.0.1');`,
            `console.log('listening');`,
        ].join('\n');
        const { stdout } = await run(process.execPath, ['--input-type=module', '-e', script], { timeout: 15_000 });
        assert.equal(stdout.trim(), 'listening');
    });

    test('uses the process uptime by default', async () => {
        const server = createHealthServer(() => ({ ready: true, checks: {} }));
        await listen(server, 0, '127.0.0.1');
        const response = await fetch(`http://127.0.0.1:${String(server.address().port)}/health/live`);
        assert.equal(typeof (await response.json()).uptime, 'number');
        await close(server);
    });

    test('reports a port that is taken, and a failed close', async () => {
        const { server } = await start(() => ({ ready: true, checks: {} }));
        const second = createHealthServer(() => ({ ready: true, checks: {} }));
        await assert.rejects(listen(second, server.address().port, '127.0.0.1'), { code: 'EADDRINUSE' });
        await close(server);
        const broken = {
            listening: true,
            close: (callback) => callback(new Error('close failed')),
            closeIdleConnections: () => {},
        };
        await assert.rejects(close(broken), /close failed/);
    });
});
