import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import net from 'node:net';
import express from 'express';
import { createClient } from 'redis';
import request from 'supertest';
import { rateLimiters } from '../../API/rateLimits.ts';
import { COMMAND_MS, connectRedis, createRedisRateStore, KEY_PREFIX } from '../../API/rateStore.ts';
import { needsRedis, REDIS_TEST_URL } from '../support/redis.js';

const opened = [];
after(async () => {
    await Promise.all(opened.map((store) => store.close()));
});

const recordingLog = () => {
    const events = [];
    const at = (fields) => events.push(fields.event);
    return { events, log: { info: at, warn: at, error: at } };
};

const storeAt = (url, log = recordingLog().log) => {
    const shared = createRedisRateStore(connectRedis(url), log);
    opened.push(shared);
    shared.start();
    return shared;
};

const until = async (check) => {
    for (let tries = 0; tries < 200 && !check(); tries += 1) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(check());
};

const worker = (shared, reads = 3) => {
    const app = express();
    app.set('trust proxy', 'loopback');
    app.use(rateLimiters({ reads, writes: reads }, shared));
    app.get('/x', (_req, res) => {
        res.json({ ok: true });
    });
    return app;
};

const someClient = () => `10.${String(randomInt(256))}.${String(randomInt(256))}.${String(randomInt(1, 255))}`;
const hit = (app, client) => request(app).get('/x').set('X-Forwarded-For', client);

const admin = async () => {
    const client = createClient({ url: REDIS_TEST_URL });
    await client.connect();
    return client;
};

const stallingProxy = async (target) => {
    const upstream = new URL(target);
    const links = new Set();
    const release = (link) => {
        link.held = false;
        for (const chunk of link.queue.splice(0)) link.outbound.write(chunk);
        if (link.closed) link.outbound.end();
    };
    const server = net.createServer((inbound) => {
        const outbound = net.connect(Number(upstream.port || 6379), upstream.hostname);
        const link = { held: false, closed: false, queue: [], outbound };
        links.add(link);
        inbound.on('data', (chunk) => (link.held ? link.queue.push(chunk) : outbound.write(chunk)));
        outbound.pipe(inbound);
        const close = () => {
            link.closed = true;
            links.delete(link);
            inbound.destroy();
            if (!link.held) outbound.end();
        };
        inbound.on('error', close).on('close', close);
        outbound.on('error', close).on('close', close);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const proxied = new URL(target);
    Object.assign(proxied, { hostname: '127.0.0.1', port: String(server.address().port) });
    return {
        url: proxied.href,
        stall: (ms) => {
            for (const link of links) {
                link.held = true;
                setTimeout(() => release(link), ms);
            }
        },
        close: () => {
            for (const link of links) link.outbound.destroy();
            return new Promise((resolve) => server.close(resolve));
        },
    };
};

describe('rate limits shared through Redis', { skip: needsRedis }, () => {
    test('two workers share one allowance, where separate memory stores would double it', async () => {
        const [one, two] = [storeAt(REDIS_TEST_URL), storeAt(REDIS_TEST_URL)];
        await until(() => one.state() === 'up' && two.state() === 'up');
        const [first, second] = [worker(one), worker(two)];
        const client = someClient();
        const statuses = [];
        for (const app of [first, second, first, second, first]) statuses.push((await hit(app, client)).status);
        assert.deepEqual(statuses, [200, 200, 200, 429, 429]);

        const [alone, other] = [worker(undefined), worker(undefined)];
        const separate = [];
        for (const app of [alone, other, alone, other]) separate.push((await hit(app, client)).status);
        assert.deepEqual(separate, [200, 200, 200, 200]);
    });

    test('keeps each count under the Miku prefix and lets it expire with the window', async () => {
        const shared = storeAt(REDIS_TEST_URL);
        await until(() => shared.state() === 'up');
        const client = someClient();
        await hit(worker(shared), client).expect(200);
        const redis = await admin();
        const ttl = await redis.pTTL(`${KEY_PREFIX}reads:${client}`);
        await redis.close();
        assert.ok(ttl > 290_000 && ttl <= 300_000, String(ttl));
    });

    test('lets requests through when Redis cannot be reached, and logs the outage once', async () => {
        const { events, log } = recordingLog();
        const shared = storeAt('redis://127.0.0.1:1', log);
        const app = worker(shared, 1);
        const client = someClient();
        for (let call = 0; call < 5; call += 1) await hit(app, client).expect(200);
        assert.equal(shared.state(), 'down');
        assert.deepEqual(events, ['rate_limits.store_down']);
    });

    test('does not hold a request longer than the command timeout when Redis stalls, and still counts it', async () => {
        const { events, log } = recordingLog();
        const proxy = await stallingProxy(REDIS_TEST_URL);
        const shared = storeAt(proxy.url, log);
        await until(() => shared.state() === 'up');
        const app = worker(shared, 1);
        const client = someClient();
        await hit(app, someClient()).expect(200);
        proxy.stall(COMMAND_MS * 4);
        const started = performance.now();
        await hit(app, client).expect(200);
        const waited = performance.now() - started;
        after(proxy.close);
        assert.ok(waited < COMMAND_MS * 3, String(waited));
        await new Promise((resolve) => setTimeout(resolve, COMMAND_MS * 4));
        await hit(app, client).expect(429);
        assert.deepEqual(events, ['rate_limits.store_ready', 'rate_limits.store_down', 'rate_limits.store_recovered']);
    });

    test('reconnects and counts again after the connection drops', async () => {
        const [user, password] = [`reconnect-${randomBytes(4).toString('hex')}`, randomBytes(24).toString('hex')];
        const redis = await admin();
        await redis.sendCommand(['ACL', 'SETUSER', user, 'on', `>${password}`, '~*', '+@all']);
        try {
            const url = new URL(REDIS_TEST_URL);
            Object.assign(url, { username: user, password });
            const shared = storeAt(url.href);
            await until(() => shared.state() === 'up');
            await redis.sendCommand(['CLIENT', 'KILL', 'USER', user]);
            await until(() => shared.state() === 'up');
            const app = worker(shared, 1);
            const client = someClient();
            await new Promise((resolve) => setTimeout(resolve, 200));
            await hit(app, client).expect(200);
            await hit(app, client).expect(429);
        } finally {
            await redis.sendCommand(['ACL', 'DELUSER', user]);
            await redis.close();
        }
    });

    test('the miku user in ops/redis/miku.conf can run the limiter and nothing else', async () => {
        const password = randomBytes(24).toString('hex');
        const rules = readFileSync(new URL('../../ops/redis/miku.conf', import.meta.url), 'utf8')
            .split(/\r?\n/)
            .find((line) => line.startsWith('user miku '))
            .split(' ')
            .slice(2)
            .map((rule) => (rule === '#MIKU_PASSWORD_SHA256' ? `>${password}` : rule));
        const redis = await admin();
        await redis.sendCommand(['ACL', 'SETUSER', 'miku', 'reset', ...rules]);
        try {
            const url = new URL(REDIS_TEST_URL);
            Object.assign(url, { username: 'miku', password });
            const shared = storeAt(url.href);
            await until(() => shared.state() === 'up');
            const [app, client] = [worker(shared, 1), someClient()];
            await hit(app, client).expect(200);
            await hit(app, client).expect(429);
            const miku = createClient({ url: url.href });
            await miku.connect();
            assert.equal(await miku.ping(), 'PONG');
            for (const denied of [['SET', 'other:key', '1'], ['KEYS', '*'], ['FLUSHALL'], ['CONFIG', 'GET', '*']]) {
                await assert.rejects(miku.sendCommand(denied), /NOPERM/);
            }
            await miku.close();
        } finally {
            await redis.sendCommand(['ACL', 'DELUSER', 'miku']);
            await redis.close();
        }
    });
});
