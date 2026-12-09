import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { connectMigrated } from './support/fakeDatabase.js';
import { captureLogs } from './support/logs.js';
import mongoose from 'mongoose';

let connectDB;
let isDatabaseConnected;
let disconnectDB;

before(async () => {
    ({ default: connectDB, isDatabaseConnected, disconnectDB } = await import('../DB/db.js'));
});

test('connects with MONGO_URI and logs success', async (t) => {
    const logs = captureLogs(t);
    const connect = t.mock.method(mongoose, 'connect', connectMigrated);
    process.env.MONGO_URI = 'mongodb://db.example:27017/sekai';
    await connectDB();
    assert.deepEqual(
        connect.mock.calls.map((call) => call.arguments),
        [
            [
                'mongodb://db.example:27017/sekai',
                { serverSelectionTimeoutMS: 10_000, maxPoolSize: 20, autoIndex: false, autoCreate: false },
            ],
        ],
    );
    assert.deepEqual(logs.events(), ['db.connected']);
});

test('logs the failure and exits with status 1 when the connection fails', async (t) => {
    const logs = captureLogs(t);
    const exit = t.mock.method(process, 'exit', () => {});
    t.mock.method(mongoose, 'connect', async () => {
        throw new Error('querySrv ENOTFOUND');
    });
    await connectDB();
    assert.deepEqual(logs.errors(), [['db.connect_failed', 'Error: querySrv ENOTFOUND']]);
    assert.ok(!JSON.stringify(logs.lines).includes('db.example'));
    assert.deepEqual(
        exit.mock.calls.map((call) => call.arguments),
        [[1]],
    );
});

test('hands out the driver client once the connection is up', async () => {
    const { EventEmitter } = await import('node:events');
    const client = { name: 'driver' };
    const connection = Object.assign(new EventEmitter(), {
        readyState: mongoose.ConnectionStates.connecting,
        getClient: () => client,
    });
    const { connectedClient } = await import('../DB/db.js');
    const waiting = connectedClient(connection);
    let settled = false;
    waiting.then(() => {
        settled = true;
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(settled, false);
    connection.emit('connected');
    assert.equal(await waiting, client);
    connection.readyState = mongoose.ConnectionStates.connected;
    assert.equal(await connectedClient(connection), client);
    assert.equal(typeof connectedClient, 'function');
});

test('reports whether the connection is up, and disconnects', async (t) => {
    assert.equal(isDatabaseConnected(), false);
    const disconnect = t.mock.method(mongoose, 'disconnect', async () => {});
    await disconnectDB();
    assert.equal(disconnect.mock.callCount(), 1);
});
