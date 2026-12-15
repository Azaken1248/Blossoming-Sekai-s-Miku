import { test } from 'node:test';
import assert from 'node:assert/strict';
import { processEnvironment } from '../../Config/environment.ts';

test('is the environment of this process', () => {
    assert.equal(processEnvironment(), process.env);
});
