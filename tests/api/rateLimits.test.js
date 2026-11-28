import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { DEFAULT_READS, DEFAULT_WRITES, rateLimiters, readRateLimits } from '../../API/rateLimits.ts';

describe('readRateLimits', () => {
    test('defaults to 300 reads and 30 writes per window', () => {
        assert.deepEqual(readRateLimits({}), { reads: DEFAULT_READS, writes: DEFAULT_WRITES });
        assert.deepEqual([DEFAULT_READS, DEFAULT_WRITES], [300, 30]);
        assert.deepEqual(readRateLimits({ RATE_LIMIT_READS: ' ', RATE_LIMIT_WRITES: '' }), { reads: 300, writes: 30 });
    });
    test('takes whole numbers from the environment', () => {
        assert.deepEqual(readRateLimits({ RATE_LIMIT_READS: '5', RATE_LIMIT_WRITES: '2' }), { reads: 5, writes: 2 });
    });
    test('refuses anything else', () => {
        for (const raw of ['0', '-1', '1.5', 'many']) {
            assert.throws(() => readRateLimits({ RATE_LIMIT_READS: raw }), {
                name: 'RangeError',
                message: `RATE_LIMIT_READS must be a whole number above 0, got "${raw}"`,
            });
        }
        assert.throws(() => readRateLimits({ RATE_LIMIT_WRITES: '0' }), /RATE_LIMIT_WRITES/);
    });
    test('reads the process environment by default', () => {
        assert.equal(typeof readRateLimits().reads, 'number');
    });
});

const appWith = (limits) => {
    const app = express();
    app.set('trust proxy', 'loopback');
    app.use(rateLimiters(limits));
    app.all('/x', (_req, res) => {
        res.json({ ok: true });
    });
    return app;
};

describe('rateLimiters', () => {
    test('answers 429 once a client has used up its reads', async () => {
        const app = appWith({ reads: 2, writes: 5 });
        for (let call = 0; call < 2; call += 1) await request(app).get('/x').expect(200);
        const refused = await request(app).get('/x').expect(429);
        assert.deepEqual(refused.body, { error: 'Too many requests. Wait a few minutes and try again.' });
        assert.ok(refused.headers['retry-after']);
        assert.match(refused.headers['ratelimit-policy'], /q=2; w=300/);
    });

    test('counts writes separately and more strictly', async () => {
        const app = appWith({ reads: 10, writes: 1 });
        await request(app).post('/x').expect(200);
        await request(app).post('/x').expect(429);
        await request(app).get('/x').expect(200);
        await request(app).head('/x').expect(200);
        await request(app).options('/x').expect(200);
    });

    test('keeps each client to its own allowance behind the tunnel', async () => {
        const app = appWith({ reads: 1, writes: 1 });
        await request(app).get('/x').set('X-Forwarded-For', '203.0.113.1').expect(200);
        await request(app).get('/x').set('X-Forwarded-For', '203.0.113.1').expect(429);
        await request(app).get('/x').set('X-Forwarded-For', '203.0.113.2').expect(200);
    });
});
