import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterListening } from '../../API/startup.ts';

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
