import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import path from 'node:path';
import { isHealthy } from '../../Runtime/healthcheck.ts';

const answering = (ok) => {
    const asked = [];
    return { asked, request: async (url) => (asked.push(url), { ok }) };
};

test('asks each process on its own address and reports what it says', async () => {
    const { asked, request } = answering(true);
    assert.equal(await isHealthy('bot', { BOT_HEALTH_PORT: '2021' }, request), true);
    assert.equal(await isHealthy('api', { HOST: '::1', PORT: '2019' }, request), true);
    assert.deepEqual(asked, ['http://127.0.0.1:2021/health/ready', 'http://[::1]:2019/health/ready']);
    assert.equal(await isHealthy('bot', {}, answering(false).request), false);
});

test('is unhealthy when nothing answers', async () => {
    const refused = () => Promise.reject(new TypeError('fetch failed'));
    assert.equal(await isHealthy('bot', {}, refused), false);
});

test('does not take the answer of another API on the same port as its own', async () => {
    const { asked, request } = answering(true);
    const env = { READY_FILE: path.join(import.meta.dirname, 'not-ready-yet') };
    assert.equal(await isHealthy('api', env, request), false);
    assert.deepEqual(asked, []);
    assert.equal(await isHealthy('api', { READY_FILE: import.meta.filename }, request), true);
});

test('refuses an unknown process', async () => {
    await assert.rejects(isHealthy(undefined), /Usage: healthcheck bot \| api/);
});

test('the command exits 0 when healthy and 1 when not', async (t) => {
    let status = 200;
    const server = createServer((_req, res) => res.writeHead(status).end()).listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());
    const run = async () => {
        const child = spawn(
            process.execPath,
            [path.resolve(import.meta.dirname, '../../scripts/healthcheck.js'), 'bot'],
            { env: { ...process.env, BOT_HEALTH_PORT: String(server.address().port) }, stdio: 'ignore' },
        );
        return (await once(child, 'exit'))[0];
    };
    assert.equal(await run(), 0);
    status = 503;
    assert.equal(await run(), 1);
});
