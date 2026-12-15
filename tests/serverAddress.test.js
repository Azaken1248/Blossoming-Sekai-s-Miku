import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeAddress } from '../Runtime/serverAddress.ts';

test('formats the listening address, bracketing IPv6', () => {
    assert.equal(describeAddress('127.0.0.1', 2019), 'http://127.0.0.1:2019');
    assert.equal(describeAddress('localhost', 3000), 'http://localhost:3000');
    assert.equal(describeAddress('::1', 2019), 'http://[::1]:2019');
});
