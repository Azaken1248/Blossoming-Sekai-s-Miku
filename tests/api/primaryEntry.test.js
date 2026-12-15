import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { captureLogs } from '../support/logs.js';

test('the API entry starts the primary when asked for several workers, and the primary reloads and stops them', async (t) => {
    const readyFile = path.join(mkdtempSync(path.join(tmpdir(), 'miku-ready-')), 'ready');
    Object.assign(process.env, {
        MONGO_URI: 'mongodb://db.example:27017/sekai',
        NODE_ENV: 'production',
        API_WORKERS: '2',
        REDIS_URL: 'redis://127.0.0.1:6390',
        SENTRY_DSN: '',
        READY_FILE: readyFile,
    });
    t.after(() => rmSync(path.dirname(readyFile), { recursive: true }));
    mock.module('dotenv', { exports: { default: { config: () => ({ parsed: {} }) } } });
    const forked = [];
    const settings = [];
    const cluster = {
        isPrimary: true,
        SCHED_RR: 2,
        schedulingPolicy: 1,
        setupPrimary: (options) => settings.push(options),
        fork: (env) => {
            const worker = new EventEmitter();
            worker.env = env;
            worker.process = {
                kill: (signal) => {
                    worker.signal = signal;
                    setImmediate(() => worker.emit('exit', 0, signal));
                    return true;
                },
            };
            forked.push(worker);
            setImmediate(() => worker.emit('message', 'ready'));
            return worker;
        },
    };
    mock.module('node:cluster', { exports: { default: cluster } });
    const logs = captureLogs(t);
    const exits = [];
    t.mock.method(process, 'exit', (code) => exits.push(code));
    const settle = async (check) => {
        for (let tries = 0; tries < 200 && !check(); tries += 1) await new Promise((resolve) => setImmediate(resolve));
        assert.ok(check());
    };

    await import('../../API/api.js');

    assert.equal(cluster.schedulingPolicy, cluster.SCHED_RR);
    assert.equal(settings[0].exec, fileURLToPath(new URL('../../API/api.js', import.meta.url)));
    assert.deepEqual(
        forked.map(({ env }) => [env.MIKU_API_WORKER, env.READY_FILE]),
        [
            ['0', ''],
            ['1', ''],
        ],
    );
    assert.ok(existsSync(readyFile));
    assert.deepEqual(logs.events(), ['cluster.starting', 'cluster.ready']);
    assert.ok(logs.lines.every((line) => line.service === 'api'));

    process.emit('SIGHUP');
    await settle(() => logs.events().includes('cluster.reloaded'));
    assert.deepEqual(
        forked.map(({ env, signal }) => [env.MIKU_API_WORKER, signal]),
        [
            ['0', 'SIGTERM'],
            ['1', 'SIGTERM'],
            ['0', undefined],
            ['1', undefined],
        ],
    );

    process.emit('SIGTERM');
    await settle(() => exits.length > 0);
    assert.deepEqual(exits, [0]);
    assert.deepEqual(
        forked.map(({ signal }) => signal),
        ['SIGTERM', 'SIGTERM', 'SIGTERM', 'SIGTERM'],
    );
    assert.deepEqual(
        logs.lines.filter((line) => line.event === 'shutdown.step').map((line) => line.step),
        ['workers'],
    );
});
