import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findConfigProblems } from '../../Config/check.ts';
import { CLUSTER_MODE, isFirstWorker } from '../../Config/workers.ts';
import { GUILD_ENV } from './settings.js';

const PASSWORD = 'p'.repeat(40);
const API = { ...GUILD_ENV, MONGO_URI: 'mongodb://127.0.0.1:27017/sekai', NODE_ENV: 'production' };
const REDIS_URL = `redis://miku:${PASSWORD}@127.0.0.1:6380/0`;

test('one API process needs no Redis', () => {
    assert.deepEqual(findConfigProblems('api', API), []);
    assert.deepEqual(findConfigProblems('api', { ...API, exec_mode: 'fork_mode' }), []);
});

test('API workers under pm2 need Redis so they share one rate limit', () => {
    assert.equal(CLUSTER_MODE, 'cluster_mode');
    assert.deepEqual(findConfigProblems('api', { ...API, exec_mode: CLUSTER_MODE }), [
        'REDIS_URL: must be set when the API runs as several workers, so they share one rate limit',
    ]);
    assert.equal(findConfigProblems('api', { ...API, exec_mode: CLUSTER_MODE, REDIS_URL: ' ' }).length, 1);
    assert.deepEqual(findConfigProblems('api', { ...API, exec_mode: CLUSTER_MODE, REDIS_URL }), []);
    assert.deepEqual(findConfigProblems('api', { ...API, REDIS_URL: `rediss://miku:${PASSWORD}@cache.test:6380` }), []);
    assert.ok(
        !findConfigProblems('bot', { ...GUILD_ENV, exec_mode: CLUSTER_MODE })
            .join()
            .includes('REDIS_URL'),
    );
});

test('a wrong Redis address is named without its password', () => {
    for (const bad of [`http://miku:${PASSWORD}@127.0.0.1:6380`, `miku:${PASSWORD}`, `no address ${PASSWORD}`]) {
        const problems = findConfigProblems('api', { ...API, REDIS_URL: bad });
        assert.deepEqual(problems, ['REDIS_URL: must be a redis:// or rediss:// address']);
        assert.ok(!problems.join().includes(PASSWORD));
    }
});

test('the first pm2 worker, or a process outside pm2, runs the startup report', () => {
    assert.equal(isFirstWorker({}), true);
    assert.equal(isFirstWorker({ NODE_APP_INSTANCE: '0' }), true);
    assert.equal(isFirstWorker({ NODE_APP_INSTANCE: '3' }), false);
});
