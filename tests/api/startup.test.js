import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterListening, listening } from '../../API/startup.ts';

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('tells pm2 the worker is ready, and only the first worker reports the login status', async () => {
    const sent = [];
    const parent = {
        send(message) {
            sent.push([this, message]);
        },
    };
    const reports = [];
    const report = async () => reports.push('report');
    afterListening(parent, true, report, assert.fail);
    afterListening(parent, false, report, assert.fail);
    await settle();
    assert.deepEqual(sent, [
        [parent, 'ready'],
        [parent, 'ready'],
    ]);
    assert.deepEqual(reports, ['report']);
});

test('runs outside pm2 and passes on a failed report', async () => {
    const failures = [];
    const failure = new Error('database away');
    afterListening(
        {},
        true,
        () => Promise.reject(failure),
        (error) => failures.push(error),
    );
    await settle();
    assert.deepEqual(failures, [failure]);
});

test('runs the ready steps only once the port is really open, and throws a listen error to the crash handler', () => {
    const calls = [];
    listening(() => calls.push('ready'))();
    const taken = Object.assign(new Error('listen EADDRINUSE'), { code: 'EADDRINUSE' });
    assert.throws(() => listening(() => calls.push('ready'))(taken), taken);
    listening(
        () => calls.push('ready'),
        (error) => calls.push(error.code),
    )(taken);
    assert.deepEqual(calls, ['ready', 'EADDRINUSE']);
});
