import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    COMMAND_MS,
    connectRedis,
    createRedisRateStore,
    KEY_PREFIX,
    memoryRateStore,
    RECONNECT_MAX_MS,
    rateStoreFor,
    reconnectDelay,
} from '../../API/rateStore.ts';

const fakeRedis = ({ replies = [], connect = () => Promise.resolve(), close = () => Promise.resolve() } = {}) => {
    const listeners = new Map();
    const sent = [];
    return {
        sent,
        emit: (event, value) => listeners.get(event)?.(value),
        port: {
            sendCommand: async (args) => {
                sent.push(args);
                const reply = replies.shift();
                if (reply instanceof Error) throw reply;
                return reply;
            },
            connect,
            close,
            on: (event, listener) => listeners.set(event, listener),
        },
    };
};

const recordingLog = () => {
    const lines = [];
    const at = (level) => (fields) => lines.push({ level, ...fields });
    return { lines, log: { info: at('info'), warn: at('warn'), error: at('error') } };
};

describe('the in-memory rate store', () => {
    test('leaves express-rate-limit on its own store and logger', async () => {
        assert.equal(memoryRateStore.store('reads'), undefined);
        assert.equal(memoryRateStore.logger, undefined);
        assert.equal(memoryRateStore.state(), 'memory');
        assert.equal(memoryRateStore.start(), undefined);
        assert.equal(await memoryRateStore.close(), undefined);
        assert.equal(rateStoreFor(undefined, recordingLog().log), memoryRateStore);
    });
});

describe('the Redis rate store', () => {
    test('keys each limiter under the Miku prefix', async () => {
        const redis = fakeRedis({ replies: [[1, 300_000]] });
        const shared = createRedisRateStore(redis.port, recordingLog().log);
        const store = shared.store('reads');
        assert.equal(store.prefix, `${KEY_PREFIX}reads:`);
        assert.equal(KEY_PREFIX, 'miku:rl:');
        store.windowMs = 300_000;
        store.incrementScriptSha = Promise.resolve('sha');
        assert.equal((await store.increment('203.0.113.1')).totalHits, 1);
        assert.deepEqual(redis.sent, [['EVALSHA', 'sha', '1', 'miku:rl:reads:203.0.113.1', '300000']]);
    });

    test('logs one line when the store goes down and one when it comes back', async () => {
        const failure = new Error('ECONNREFUSED');
        const redis = fakeRedis({ replies: [failure, failure, [1, 1000], [2, 999]] });
        const { lines, log } = recordingLog();
        const shared = createRedisRateStore(redis.port, log);
        assert.equal(shared.state(), 'connecting');
        const store = shared.store('reads');
        store.windowMs = 1000;
        store.incrementScriptSha = Promise.resolve('sha');
        await assert.rejects(store.increment('a'), failure);
        await assert.rejects(store.increment('a'), failure);
        redis.emit('error', failure);
        assert.equal(shared.state(), 'down');
        await store.increment('a');
        await store.increment('a');
        redis.emit('ready');
        assert.equal(shared.state(), 'up');
        assert.deepEqual(
            lines.map(({ level, event, err }) => [level, event, err?.message]),
            [
                ['error', 'rate_limits.store_down', 'ECONNREFUSED'],
                ['info', 'rate_limits.store_recovered', undefined],
            ],
        );
    });

    test('does not call it an outage while the first connection is still opening', async () => {
        const failure = new Error('The client is offline');
        const redis = fakeRedis({ replies: [failure, [1, 1000]] });
        const { lines, log } = recordingLog();
        const shared = createRedisRateStore(redis.port, log);
        const store = shared.store('reads');
        store.windowMs = 1000;
        store.incrementScriptSha = Promise.resolve('sha');
        await assert.rejects(store.increment('a'), failure);
        assert.equal(shared.state(), 'connecting');
        await store.increment('a');
        assert.deepEqual(
            lines.map(({ event }) => event),
            ['rate_limits.store_ready'],
        );
    });

    test('says ready the first time it connects', () => {
        const redis = fakeRedis();
        const { lines, log } = recordingLog();
        const shared = createRedisRateStore(redis.port, log);
        redis.emit('ready');
        redis.emit('ready');
        assert.equal(shared.state(), 'up');
        assert.deepEqual(
            lines.map(({ event }) => event),
            ['rate_limits.store_ready'],
        );
    });

    test('passes on limiter misuse and warnings, and drops store errors it already logged', () => {
        const { lines, log } = recordingLog();
        const shared = createRedisRateStore(fakeRedis().port, log);
        const misuse = Object.assign(new Error('bad ip'), { code: 'ERR_ERL_KEY_GEN_IPV6' });
        shared.logger.error(misuse);
        shared.logger.error(new Error('NOSCRIPT uploading script failed'));
        shared.logger.error(Object.assign(new Error('odd'), { code: 42 }));
        shared.logger.error(null);
        shared.logger.warn('changed default');
        assert.deepEqual(
            lines.map(({ level, event, err, warning }) => [level, event, err?.code ?? warning]),
            [
                ['error', 'rate_limits.misconfigured', 'ERR_ERL_KEY_GEN_IPV6'],
                ['warn', 'rate_limits.warning', 'changed default'],
            ],
        );
    });

    test('connects in the background and marks the store down when it cannot', async () => {
        const failure = new Error('no route');
        const { lines, log } = recordingLog();
        const shared = createRedisRateStore(fakeRedis({ connect: () => Promise.reject(failure) }).port, log);
        assert.equal(shared.start(), undefined);
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(shared.state(), 'down');
        assert.deepEqual(
            lines.map(({ event }) => event),
            ['rate_limits.store_down'],
        );
    });

    test('closes quietly, even when the connection already went', async () => {
        let closed = 0;
        const quiet = createRedisRateStore(fakeRedis({ close: async () => (closed += 1) }).port, recordingLog().log);
        await quiet.close();
        const broken = createRedisRateStore(
            fakeRedis({ close: () => Promise.reject(new Error('The client is closed')) }).port,
            recordingLog().log,
        );
        await broken.close();
        assert.equal(closed, 1);
    });

    test('backs off between reconnects up to five seconds', () => {
        assert.deepEqual([0, 1, 2, 6, 7, 20].map(reconnectDelay), [
            50,
            100,
            200,
            3200,
            RECONNECT_MAX_MS,
            RECONNECT_MAX_MS,
        ]);
        assert.equal(RECONNECT_MAX_MS, 5000);
        assert.equal(COMMAND_MS, 500);
    });

    test('builds a Redis client only when an address is set', async () => {
        const shared = rateStoreFor('redis://127.0.0.1:1', recordingLog().log);
        assert.notEqual(shared, memoryRateStore);
        assert.equal(shared.state(), 'connecting');
        await shared.close();
        const port = connectRedis('redis://127.0.0.1:1');
        assert.deepEqual(Object.keys(port).sort(), ['close', 'connect', 'on', 'sendCommand']);
        await port.close().catch(() => undefined);
    });
});
