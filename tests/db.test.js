import { before, test } from 'node:test';
import assert from 'node:assert/strict';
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
    const connect = t.mock.method(mongoose, 'connect', async () => mongoose);
    process.env.MONGO_URI = 'mongodb://db.example:27017/sekai';
    await connectDB();
    assert.deepEqual(
        connect.mock.calls.map((call) => call.arguments),
        [['mongodb://db.example:27017/sekai', { serverSelectionTimeoutMS: 10_000 }]],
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

test('reports whether the connection is up, and disconnects', async (t) => {
    assert.equal(isDatabaseConnected(), false);
    const disconnect = t.mock.method(mongoose, 'disconnect', async () => {});
    await disconnectDB();
    assert.equal(disconnect.mock.callCount(), 1);
});
