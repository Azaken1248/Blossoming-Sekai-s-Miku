import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apiChecks } from '../../Staging/apiChecks.ts';
import { expect, runChecks } from '../../Staging/checks.ts';

test('runs every check, prints one line each and fails if any fails', async () => {
    const lines = [];
    const checks = [
        { name: 'first', run: async () => expect([1], [1], 'the list') },
        { name: 'second', run: async () => expect(500, 200, 'the status') },
        { name: 'third', run: () => Promise.reject(new Error('one\ntwo')) },
    ];
    assert.equal(await runChecks(checks, (line) => lines.push(line)), false);
    assert.deepEqual(lines, ['ok    first', 'FAIL  second: the status is 500, expected 200', 'FAIL  third: one']);
    assert.equal(await runChecks(checks.slice(0, 1), () => {}), true);
});

test('the API checks fail when the API answers anything else', async () => {
    const request = async () => new Response('{}', { status: 500 });
    const lines = [];
    const checks = apiChecks({ base: 'http://api', key: 'k', request }, { discordId: '1' });
    assert.equal(await runChecks(checks, (line) => lines.push(line)), false);
    assert.equal(lines.filter((line) => line.startsWith('FAIL')).length, 4);
});
