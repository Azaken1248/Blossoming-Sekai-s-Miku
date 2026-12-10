import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import {
    createPrimary,
    onReload,
    PRIMARY_DEADLINE_MS,
    READY_MS,
    RELOAD_SIGNAL,
    RESPAWN_MAX_MS,
    RESPAWN_MS,
    respawnDelay,
} from '../../API/cluster.ts';
import { SHUTDOWN_DEADLINE_MS } from '../../Runtime/shutdown.ts';

const READY = 20;
const RESPAWN = 5;

const harness = ({ count = 2, plan = () => 'ready', alone = false, readyMs = READY } = {}) => {
    const forked = [];
    const events = [];
    const exits = [];
    const sent = [];
    const parent = alone ? {} : { send: (message) => sent.push(message) };
    const log = (level) => (fields) => events.push({ level, ...fields });
    const fork = (index) => {
        const emitter = new EventEmitter();
        const worker = {
            index,
            signals: [],
            on: (event, listener) => emitter.on(event, listener),
            kill: (signal) => {
                worker.signals.push(signal);
                if (!worker.stubborn) setImmediate(() => worker.exit(0, signal));
            },
            say: (message) => emitter.emit('message', message),
            exit: (code = 1, signal = null) => {
                if (worker.gone) return;
                worker.gone = true;
                events.push({ level: 'trace', event: 'exited', worker: index, n: forked.indexOf(worker) });
                emitter.emit('exit', code, signal);
            },
        };
        forked.push(worker);
        const step = plan(index, forked.length - 1, worker);
        if (step === 'ready') queueMicrotask(() => worker.say('ready'));
        if (step === 'crash') setImmediate(() => worker.exit(1));
        return worker;
    };
    const primary = createPrimary({
        count,
        fork,
        logger: { info: log('info'), warn: log('warn'), error: log('error') },
        parent,
        exit: (code) => exits.push(code),
        readyMs,
        respawnMs: RESPAWN,
    });
    const named = () => events.filter(({ level }) => level !== 'trace').map(({ event }) => event);
    return { primary, forked, events, exits, sent, named };
};

const until = async (check) => {
    for (let tries = 0; tries < 300 && !check(); tries += 1) await sleep(2);
    assert.ok(check());
};

describe('the API primary', () => {
    test('waits 90 s for each worker, gives a replacement a second at first and backs off to 30 s, and outlasts a worker shutdown', () => {
        assert.deepEqual([READY_MS, RESPAWN_MS, RESPAWN_MAX_MS], [90_000, 1_000, 30_000]);
        assert.deepEqual(
            [1, 2, 3, 5, 6, 9].map((failures) => respawnDelay(failures)),
            [1000, 2000, 4000, 16_000, 30_000, 30_000],
        );
        assert.equal(respawnDelay(2, 5), 10);
        assert.ok(PRIMARY_DEADLINE_MS > SHUTDOWN_DEADLINE_MS);
        assert.equal(RELOAD_SIGNAL, 'SIGHUP');
    });

    test('starts every worker with its own index and tells pm2 once all of them listen', async () => {
        const { primary, forked, exits, sent, named } = harness({ count: 3 });
        await primary.start();
        assert.deepEqual(
            forked.map(({ index }) => index),
            [0, 1, 2],
        );
        assert.deepEqual(sent, ['ready']);
        assert.deepEqual(named(), ['cluster.ready']);
        assert.deepEqual(exits, []);
        forked[0].say('something else');
        await primary.stop();
    });

    test('starts workers one at a time so they do not compete for the CPU', async () => {
        const waiting = [];
        const { primary, forked, sent } = harness({
            count: 3,
            readyMs: 2000,
            plan: (_index, _n, worker) => {
                waiting.push(worker);
                return 'wait';
            },
        });
        const starting = primary.start();
        for (const index of [0, 1, 2]) {
            await until(() => forked.length === index + 1);
            await sleep(5);
            assert.equal(forked.length, index + 1);
            waiting[index].say('ready');
        }
        await starting;
        assert.deepEqual(sent, ['ready']);
        await primary.stop();
    });

    test('runs outside pm2 with nobody to tell', async () => {
        const { primary, named } = harness({ count: 1, alone: true });
        await primary.start();
        assert.deepEqual(named(), ['cluster.ready']);
        await primary.stop();
    });

    test('a worker that dies or never listens at start stops the rest and exits 1', async () => {
        for (const step of ['crash', 'silent']) {
            const { primary, forked, events, exits, sent } = harness({
                plan: (index) => (index === 1 ? step : 'ready'),
            });
            await primary.start();
            assert.deepEqual(exits, [1]);
            assert.deepEqual(sent, []);
            assert.deepEqual(
                events.filter(({ level }) => level === 'error'),
                [{ level: 'error', event: 'cluster.start_failed', worker: 1 }],
            );
            assert.ok(forked.every((worker) => worker.gone));
            assert.ok(forked[0].signals.includes('SIGTERM'));
        }
    });

    test('a worker that dies later is logged and replaced in its own place', async () => {
        const { primary, forked, events } = harness();
        await primary.start();
        forked[1].exit(1, null);
        await until(() => forked.length === 3 && events.some(({ event }) => event === 'cluster.worker_restarted'));
        assert.equal(forked[2].index, 1);
        assert.deepEqual(
            events.filter(({ event }) => event?.startsWith('cluster.worker')),
            [
                { level: 'error', event: 'cluster.worker_exited', worker: 1, code: 1, signal: null },
                { level: 'info', event: 'cluster.worker_restarted', worker: 1 },
            ],
        );
        await primary.stop();
    });

    test('a replacement that fails is tried again after a longer wait', async () => {
        const { primary, forked, events } = harness({ plan: (_index, n) => (n === 2 ? 'crash' : 'ready') });
        await primary.start();
        forked[0].exit(1);
        await until(() => events.some(({ event }) => event === 'cluster.worker_restarted'));
        assert.deepEqual(
            forked.map(({ index }) => index),
            [0, 1, 0, 0],
        );
        await primary.stop();
    });

    test('reload swaps workers one at a time, stopping each old one only after its replacement listens', async () => {
        const { primary, forked, events, named } = harness();
        await primary.start();
        await primary.reload();
        assert.deepEqual(
            forked.map(({ index }) => index),
            [0, 1, 0, 1],
        );
        const order = events
            .filter(({ level }) => level === 'trace')
            .map(({ worker, n }) => `${String(worker)}:${String(n)}`);
        assert.deepEqual(order, ['0:0', '1:1']);
        assert.deepEqual([forked[0].signals, forked[1].signals, forked[2].signals], [['SIGTERM'], ['SIGTERM'], []]);
        assert.deepEqual(named(), ['cluster.ready', 'cluster.reload_started', 'cluster.reloaded']);
        await primary.stop();
    });

    test('reload stops at a replacement that fails and keeps the old worker serving', async () => {
        const { primary, forked, named } = harness({ plan: (_index, n) => (n === 2 ? 'silent' : 'ready') });
        await primary.start();
        await primary.reload();
        assert.equal(forked.length, 3);
        assert.deepEqual([forked[0].signals, forked[1].signals, forked[2].signals], [[], [], ['SIGTERM']]);
        assert.deepEqual(named(), ['cluster.ready', 'cluster.reload_started', 'cluster.reload_failed']);
        await primary.stop();
    });

    test('reload copes with the old worker dying meanwhile, replacing it once', async () => {
        const { primary, forked, events } = harness({
            count: 1,
            plan: (_index, n, worker) => {
                if (n === 0) return 'ready';
                queueMicrotask(() => {
                    forked[0].exit(1);
                    queueMicrotask(() => worker.say('ready'));
                });
                return 'wait';
            },
        });
        await primary.start();
        await primary.reload();
        await sleep(RESPAWN * 4);
        assert.equal(forked.length, 2);
        assert.ok(events.some(({ event }) => event === 'cluster.reloaded'));
        await primary.stop();
    });

    test('a failed reload whose old worker also died gets a replacement', async () => {
        const { primary, forked, events } = harness({
            count: 1,
            plan: (_index, n, worker) => {
                if (n !== 1) return 'ready';
                setImmediate(() => {
                    forked[0].exit(1);
                    setImmediate(() => worker.exit(1));
                });
                return 'wait';
            },
        });
        await primary.start();
        await primary.reload();
        await until(() => events.some(({ event }) => event === 'cluster.worker_restarted'));
        assert.equal(forked.length, 3);
        await primary.stop();
    });

    test('a pending replacement waits while reload is already filling the place', async () => {
        const { primary, forked } = harness({
            count: 1,
            readyMs: 1000,
            plan: (_index, n) => (n === 1 ? 'slow' : 'ready'),
        });
        await primary.start();
        forked[0].exit(1);
        const reloading = primary.reload();
        await sleep(RESPAWN * 4);
        forked[1].say('ready');
        await reloading;
        await sleep(RESPAWN * 4);
        assert.equal(forked.length, 2);
        await primary.stop();
    });

    test('a pending replacement is dropped once reload has filled the place', async () => {
        const { primary, forked } = harness({ count: 1 });
        await primary.start();
        forked[0].exit(1);
        await primary.reload();
        await sleep(RESPAWN * 4);
        assert.equal(forked.length, 2);
        await primary.stop();
    });

    test('reload leaves a place that is being refilled, and a second reload or one during stop is skipped', async () => {
        const { primary, forked, events } = harness({
            count: 1,
            readyMs: 1000,
            plan: (_index, n) => (n === 1 ? 'slow' : 'ready'),
        });
        await primary.start();
        forked[0].exit(1);
        await until(() => forked.length === 2);
        await primary.reload();
        assert.equal(forked.length, 2);
        forked[1].say('ready');
        await until(() => events.some(({ event }) => event === 'cluster.worker_restarted'));

        const again = primary.reload();
        await primary.reload();
        await again;
        const stopping = primary.stop();
        await primary.reload();
        await stopping;
        assert.deepEqual(
            events.filter(({ event }) => event === 'cluster.reload_skipped').map(({ reason }) => reason),
            ['reloading', 'stopping'],
        );
    });

    test('stop sends SIGTERM to every worker, waits for them, and replaces nothing after', async () => {
        const { primary, forked, named } = harness();
        await primary.start();
        forked[0].exit(1);
        forked[1].stubborn = true;
        const stopping = primary.stop();
        forked[1].exit(0, 'SIGTERM');
        await stopping;
        await sleep(RESPAWN * 4);
        assert.equal(forked.length, 2);
        assert.deepEqual(forked[1].signals, ['SIGTERM']);
        assert.deepEqual(named(), ['cluster.ready', 'cluster.worker_exited']);
    });

    test('stop during a replacement leaves nothing running or scheduled', async () => {
        const { primary, forked } = harness({ count: 1, plan: (_index, n) => (n === 1 ? 'slow' : 'ready') });
        await primary.start();
        forked[0].exit(1);
        await until(() => forked.length === 2);
        await primary.stop();
        await sleep(RESPAWN * 4);
        assert.equal(forked.length, 2);
        assert.ok(forked[1].gone);
    });

    test('SIGHUP starts a reload', () => {
        const target = new EventEmitter();
        let reloads = 0;
        onReload(async () => {
            reloads += 1;
        }, target);
        target.emit('SIGHUP');
        assert.equal(reloads, 1);
    });
});
