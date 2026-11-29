import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { requestLog } from '../../API/middleware/requestLog.ts';
import { rateLimiters } from '../../API/rateLimits.ts';

const appWith = (limits) => {
    const app = express();
    app.set('trust proxy', 'loopback');
    app.use(requestLog);
    app.use(rateLimiters(limits));
    app.all(['/x', '/api/v1x', '/api/v1', '/api/v1/x'], (_req, res) => {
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

    test('answers v1 with a RATE_LIMITED problem and Retry-After', async () => {
        const app = appWith({ reads: 1, writes: 5 });
        await request(app).get('/api/v1/x').expect(200);
        for (const path of ['/api/v1/x', '/api/v1', '/api/v1?limit=1']) {
            const refused = await request(app).get(path).expect(429);
            assert.equal(refused.headers['content-type'], 'application/problem+json; charset=utf-8');
            assert.deepEqual(refused.body, {
                type: 'https://sekaiapi.azaken.com/problems/rate-limited',
                title: 'Too many requests',
                status: 429,
                code: 'RATE_LIMITED',
                detail: 'Wait for the seconds in Retry-After, then try again.',
                requestId: refused.headers['x-request-id'],
            });
            assert.match(refused.headers['retry-after'], /^\d+$/);
        }
        const old = await request(app).get('/api/v1x').expect(429);
        assert.deepEqual(old.body, { error: 'Too many requests. Wait a few minutes and try again.' });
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
