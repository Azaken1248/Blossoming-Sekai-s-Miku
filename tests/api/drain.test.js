import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import express from 'express';
import { createDrain } from '../../API/drain.ts';

const get = (port, agent) =>
    new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port, path: '/', agent }, (res) => {
            res.resume();
            res.on('end', () => resolve(res.headers.connection));
        }).on('error', reject);
    });

test('once draining, every answer closes its connection so the client moves to a worker that stays', async () => {
    const drain = createDrain();
    const app = express();
    app.use(drain.middleware);
    app.get('/', (_req, res) => {
        res.send('ok');
    });
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address();
    const agent = new http.Agent({ keepAlive: true });
    try {
        assert.equal(await get(port, agent), 'keep-alive');
        drain.start();
        assert.equal(await get(port, agent), 'close');
    } finally {
        agent.destroy();
        server.close();
    }
});
