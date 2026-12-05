import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import express from 'express';
import { createDrain, DRAIN_GRACE_MS } from '../../API/drain.ts';

const request = (port, agent) =>
    new Promise((resolve) => {
        http.get({ host: '127.0.0.1', port, path: '/', agent }, (res) => {
            res.resume();
            res.on('close', () => resolve(res.headers.connection));
        }).on('error', (error) => resolve(error.code));
    });

const serve = async () => {
    const drain = createDrain();
    const app = express();
    app.use(drain.middleware);
    app.get('/', (_req, res) => {
        res.send('ok');
    });
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return { drain, server, port: server.address().port };
};

test('waits a second for busy connections to hang up before closing idle ones', () => {
    assert.equal(DRAIN_GRACE_MS, 1_000);
});

test('stops taking connections, tells busy clients to hang up, and drops none of their requests', async () => {
    const { drain, server, port } = await serve();
    const agent = new http.Agent({ keepAlive: true, maxSockets: 6 });
    const idle = new http.Agent({ keepAlive: true });
    assert.equal(await request(port, idle), 'keep-alive');
    const answers = [];
    let busy = true;
    const traffic = Array.from({ length: 6 }, async () => {
        while (busy) answers.push(await request(port, agent));
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const stopping = drain.stop(server, 150);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(server.listening, false);
    await stopping;
    busy = false;
    await Promise.all(traffic);
    agent.destroy();
    idle.destroy();
    assert.ok(answers.includes('keep-alive'));
    assert.ok(answers.includes('close'));
    assert.deepEqual(
        answers.filter((answer) => answer !== 'keep-alive' && answer !== 'close'),
        answers.filter((answer) => answer === 'ECONNREFUSED'),
    );
});

test('a server that is not listening has nothing to drain', async () => {
    await createDrain().stop({ listening: false, closeIdleConnections: assert.fail });
});

test('a listener that cannot be closed fails the step at once, without an unhandled rejection', async () => {
    const server = http.createServer();
    Object.defineProperty(server, 'listening', { value: true });
    await assert.rejects(createDrain().stop(server, 10), { code: 'ERR_SERVER_NOT_RUNNING' });
});
