import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findConfigProblems } from '../../Config/check.ts';
import { isFirstWorker, WORKER_VARIABLE } from '../../Config/workers.ts';
import { GUILD_ENV } from './settings.js';

const PASSWORD = 'p'.repeat(40);
const API = { ...GUILD_ENV, MONGO_URI: 'mongodb://127.0.0.1:27017/sekai', NODE_ENV: 'production' };
const REDIS_URL = `redis://miku:${PASSWORD}@127.0.0.1:6380/0`;
const NEEDS_REDIS = 'REDIS_URL: must be set when API_WORKERS is above 1, so the workers share one rate limit';

test('one API worker needs no Redis', () => {
    assert.deepEqual(findConfigProblems('api', API), []);
    assert.deepEqual(findConfigProblems('api', { ...API, API_WORKERS: '1' }), []);
    assert.deepEqual(findConfigProblems('api', { ...API, API_WORKERS: ' ' }), []);
});

test('several API workers need Redis so they share one rate limit', () => {
    assert.deepEqual(findConfigProblems('api', { ...API, API_WORKERS: '2' }), [NEEDS_REDIS]);
    assert.deepEqual(findConfigProblems('api', { ...API, API_WORKERS: '3', REDIS_URL: ' ' }), [NEEDS_REDIS]);
    assert.deepEqual(findConfigProblems('api', { ...API, API_WORKERS: '3', REDIS_URL }), []);
    assert.deepEqual(findConfigProblems('api', { ...API, REDIS_URL: `rediss://miku:${PASSWORD}@cache.test:6380` }), []);
    assert.ok(
        !findConfigProblems('bot', { ...GUILD_ENV, API_WORKERS: '3' })
            .join()
            .includes('REDIS_URL'),
    );
});

test('a worker count out of range is named once, without a second complaint about Redis', () => {
    for (const raw of ['0', '65', '2.5', 'all']) {
        assert.deepEqual(findConfigProblems('api', { ...API, API_WORKERS: raw }), [
            `API_WORKERS: API_WORKERS must be a whole number from 1 to 64, got "${raw}"`,
        ]);
    }
});

test('a wrong Redis address is named without its password', () => {
    for (const bad of [`http://miku:${PASSWORD}@127.0.0.1:6380`, `miku:${PASSWORD}`, `no address ${PASSWORD}`]) {
        const problems = findConfigProblems('api', { ...API, REDIS_URL: bad });
        assert.deepEqual(problems, ['REDIS_URL: must be a redis:// or rediss:// address']);
        assert.ok(!problems.join().includes(PASSWORD));
    }
});

test('the first worker, or a process with no primary, runs the startup report', () => {
    assert.equal(WORKER_VARIABLE, 'MIKU_API_WORKER');
    assert.equal(isFirstWorker({}), true);
    assert.equal(isFirstWorker({ MIKU_API_WORKER: '0' }), true);
    assert.equal(isFirstWorker({ MIKU_API_WORKER: '2' }), false);
    assert.equal(isFirstWorker({ NODE_APP_INSTANCE: '2' }), true);
});
