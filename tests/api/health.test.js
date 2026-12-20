import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { live, ready } from '../../API/health.ts';
import { requestIdOf, requestLog } from '../../API/middleware/requestLog.ts';
import { VERSION } from '../../Runtime/version.ts';
import { logger } from '../../Runtime/logger.ts';
import { captureLogs } from '../support/logs.js';

const RAY = '8f3c2a1b4d5e6f70-SIN';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('health routes', () => {
    test('live answers while the process runs', async () => {
        const app = express().get('/health/live', live);
        const response = await request(app).get('/health/live').expect(200);
        assert.equal(response.headers['cache-control'], 'no-store');
        assert.deepEqual(Object.keys(response.body), ['status', 'version', 'uptime']);
        assert.equal(response.body.status, 'ok');
        assert.equal(response.body.version, VERSION);
    });

    test('ready depends on the database', async () => {
        let connected = true;
        const app = express().get(
            '/health/ready',
            ready(() => connected),
        );
        assert.deepEqual((await request(app).get('/health/ready').expect(200)).body, {
            status: 'ok',
            checks: { database: true },
            rateLimits: 'memory',
        });
        connected = false;
        const response = await request(app).get('/health/ready').expect(503);
        assert.deepEqual(response.body, { status: 'unavailable', checks: { database: false }, rateLimits: 'memory' });
        assert.equal(response.headers['cache-control'], 'no-store');
    });

    test('ready shows the rate-limit store but stays ready while it is down', async () => {
        const app = express().get(
            '/health/ready',
            ready(
                () => true,
                () => 'down',
            ),
        );
        assert.deepEqual((await request(app).get('/health/ready').expect(200)).body, {
            status: 'ok',
            checks: { database: true },
            rateLimits: 'down',
        });
    });

    test('ready asks mongoose by default', async () => {
        const app = express().get('/health/ready', ready());
        assert.deepEqual((await request(app).get('/health/ready').expect(503)).body.checks, { database: false });
    });
});

describe('request log', () => {
    const appWithLog = () =>
        express()
            .use(requestLog)
            .get('/api/users/:discordId', (_req, res) => {
                logger.info({ event: 'inside' });
                res.status(201).json({});
            });

    test('takes the Cloudflare ray as the id only when it is well formed', () => {
        const req = (ray) => ({ get: () => ray });
        assert.equal(requestIdOf(req(RAY)), RAY);
        assert.match(requestIdOf(req('8f3c-SIN\nforged')), UUID);
        assert.match(requestIdOf(req(undefined)), UUID);
    });

    test('returns the id, logs one line per request with the route pattern, and tags lines inside it', async (t) => {
        const logs = captureLogs(t);
        const response = await request(appWithLog())
            .get('/api/users/100000000000000001?search=name')
            .set('cf-ray', RAY);
        assert.equal(response.headers['x-request-id'], RAY);
        await new Promise((resolve) => setImmediate(resolve));
        const [inside, line] = logs.lines;
        assert.deepEqual([inside.event, inside.requestId], ['inside', RAY]);
        assert.deepEqual(
            { ...line, time: undefined, ms: typeof line.ms, level: line.level },
            {
                level: 'info',
                time: undefined,
                service: line.service,
                event: 'http.request',
                requestId: RAY,
                method: 'GET',
                route: '/api/users/:discordId',
                status: 201,
                ms: 'number',
            },
        );
        assert.ok(!JSON.stringify(logs.lines).includes('search=name'));
    });

    test('names a request no route matched', async (t) => {
        const logs = captureLogs(t);
        const response = await request(appWithLog()).get('/nowhere').expect(404);
        assert.match(response.headers['x-request-id'], UUID);
        await new Promise((resolve) => setImmediate(resolve));
        assert.deepEqual(
            logs.lines.map(({ route, status }) => [route, status]),
            [['unmatched', 404]],
        );
    });
});
