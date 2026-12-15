import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readySignal } from '../../Runtime/ready.ts';

test('passes ready straight to the parent process when no file is named', () => {
    const parent = { send: () => true };
    assert.equal(readySignal(undefined, parent), parent);
    assert.equal(readySignal(undefined), process);
});

test('writes the ready file, and still tells a parent if there is one', (t) => {
    const directory = mkdtempSync(path.join(tmpdir(), 'miku-ready-'));
    t.after(() => rmSync(directory, { recursive: true }));
    const file = path.join(directory, 'ready');
    const sent = [];
    readySignal(file, { send: (message) => sent.push(message) }).send('ready');
    assert.deepEqual([sent, readFileSync(file, 'utf8')], [['ready'], 'ready']);
    readySignal(file, {}).send('ready');
});
