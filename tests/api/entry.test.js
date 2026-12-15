import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { connectMigrated } from '../support/fakeDatabase.js';
import { captureLogs } from '../support/logs.js';

test('connects to the database and listens on the configured host and port', async (t) => {
    Object.assign(process.env, {
        MONGO_URI: 'mongodb://db.example:27017/sekai',
        PORT: '2019',
        HOST: '::1',
        NODE_ENV: 'production',
        CORS_ORIGINS: '',
    });
    mock.module('dotenv', { exports: { default: { config: () => ({ parsed: {} }) } } });
    const connect = t.mock.method(mongoose, 'connect', connectMigrated);
    const logs = captureLogs(t);
    const { default: app } = await import('../../API/app.ts');
    const { apiKeys } = await import('../../Utils/DBUtils/index.ts');
    t.mock.method(apiKeys, 'list', async () => {
        throw new Error('database away');
    });
    const listen = t.mock.method(app, 'listen', () => ({ listening: false }));
    const disconnect = t.mock.method(mongoose, 'disconnect', async () => {});
    const exits = [];
    t.mock.method(process, 'exit', (code) => exits.push(code));

    await import('../../API/api.js');

    assert.equal(connect.mock.callCount(), 1);
    assert.equal(listen.mock.callCount(), 1);
    const [address, onListening] = listen.mock.calls[0].arguments;
    assert.deepEqual(address, { port: 2019, host: '::1', reusePort: false });

    assert.deepEqual(logs.events(), ['startup.begin', 'db.connected']);
    assert.ok(logs.lines.every((line) => line.service === 'api'));
    logs.clear();
    onListening();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(
        logs.lines.map(({ event, address, cors }) => ({ event, address, cors })),
        [
            {
                event: 'startup.ready',
                address: 'http://[::1]:2019',
                cors: '[CORS] Allowing https://sekai.azaken.com [from default]',
            },
            { event: 'auth.status_failed', address: undefined, cors: undefined },
        ],
    );

    process.emit('SIGTERM');
    for (let attempt = 0; attempt < 50 && exits.length === 0; attempt += 1) {
        await new Promise((resolve) => setImmediate(resolve));
    }
    assert.deepEqual(exits, [0]);
    assert.equal(disconnect.mock.callCount(), 1);
    assert.deepEqual(
        logs.lines.filter((line) => line.event === 'shutdown.step').map((line) => line.step),
        ['http', 'rate limits', 'database'],
    );
});
