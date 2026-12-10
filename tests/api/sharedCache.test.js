import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { CACHE_PREFIX, cachedOnce, FAILED_SUFFIX, keyOf, noCache, redisCache } from '../../API/sharedCache.ts';
import { ANALYTICS_TIME_MS, groupAssignments, pageAssignments } from '../../Utils/DBUtils/analyticsRecords.ts';

describe('without Redis', () => {
    test('nothing is kept, so every request computes fresh', async () => {
        await noCache.set('a', 'one', 60);
        assert.equal(await noCache.get('a'), null);
    });
});

describe('the Redis cache', () => {
    test('reads and writes under its own prefix with an expiry', async () => {
        const sent = [];
        const cache = redisCache(async (...args) => {
            sent.push(args);
            return args[0] === 'GET' ? 'stored' : 'OK';
        });
        assert.equal(await cache.get('stats:1'), 'stored');
        await cache.set('stats:1', '{"a":1}', 300);
        assert.deepEqual(sent, [
            ['GET', `${CACHE_PREFIX}stats:1`],
            ['SET', `${CACHE_PREFIX}stats:1`, '{"a":1}', 'EX', '300'],
        ]);
        assert.equal(CACHE_PREFIX, 'miku:cache:');
    });

    test('treats a miss or a Redis failure as nothing cached', async () => {
        assert.equal(await redisCache(async () => null).get('a'), null);
        const down = redisCache(async () => {
            throw new Error('redis down');
        });
        assert.equal(await down.get('a'), null);
        assert.equal(await down.set('a', 'b', 1), undefined);
    });
});

describe('cache keys', () => {
    test('ignore the order of fields at any depth, and differ by name and value', () => {
        const key = keyOf('stats', { groupBy: 'status', filter: { b: [2, { y: 1, x: 0 }], a: null } });
        assert.equal(key, keyOf('stats', { filter: { a: null, b: [2, { x: 0, y: 1 }] }, groupBy: 'status' }));
        assert.match(key, /^stats:[0-9a-f]{64}$/);
        assert.notEqual(key, keyOf('stats', { groupBy: 'roleName' }));
        assert.notEqual(key.split(':')[1], keyOf('other', { groupBy: 'status' }).split(':')[1]);
    });
});

const world = (failure) => {
    const stored = new Map();
    const kept = [];
    const cache = {
        get: async (key) => stored.get(key) ?? null,
        set: async (key, value, seconds) => {
            stored.set(key, value);
            kept.push([key, value, seconds]);
        },
    };
    const asked = [];
    let finish;
    let fail;
    const compute = (input) => {
        asked.push(input);
        return new Promise((resolve, reject) => {
            finish = resolve;
            fail = reject;
        });
    };
    const cached = cachedOnce({ name: 'stats', cache, compute, seconds: 300, failure });
    return { cache, kept, asked, cached, finish: (value) => finish(value), fail: (error) => fail(error) };
};

describe('computing once', () => {
    test('shares one computation between requests that arrive while it runs, then serves the cache', async () => {
        const { asked, cached, finish } = world();
        const first = cached({ groupBy: 'status' });
        const second = cached({ groupBy: 'status' });
        await new Promise((resolve) => setImmediate(resolve));
        finish({ data: [1] });
        assert.deepEqual(await Promise.all([first, second]), [{ data: [1] }, { data: [1] }]);
        assert.deepEqual(await cached({ groupBy: 'status' }), { data: [1] });
        assert.equal(asked.length, 1);
    });

    test('does not keep a failure, so the next request tries again', async () => {
        const { asked, cached, fail, finish } = world();
        const failing = cached({ groupBy: 'status' });
        await new Promise((resolve) => setImmediate(resolve));
        fail(new Error('too slow'));
        await assert.rejects(failing, /too slow/);
        const retried = cached({ groupBy: 'status' });
        await new Promise((resolve) => setImmediate(resolve));
        finish({ data: [] });
        assert.deepEqual(await retried, { data: [] });
        assert.equal(asked.length, 2);
    });
});

describe('keeping a failure', () => {
    const tooSlow = Object.assign(new Error('too slow'), { code: 50 });
    const failure = {
        matches: (error) => error.code === 50,
        seconds: 60,
        remembered: () => new Error('still too slow'),
    };

    test('a matching failure is kept for its own time, and answers at once until it expires', async () => {
        const { asked, cached, fail, kept } = world(failure);
        const failing = cached({ groupBy: 'status' });
        await new Promise((resolve) => setImmediate(resolve));
        fail(tooSlow);
        await assert.rejects(failing, /too slow/);
        assert.deepEqual(kept, [[`${keyOf('stats', { groupBy: 'status' })}${FAILED_SUFFIX}`, '1', 60]]);
        await assert.rejects(cached({ groupBy: 'status' }), /still too slow/);
        assert.equal(asked.length, 1);
    });

    test('other failures and other queries are not kept', async () => {
        const { asked, cached, fail, kept } = world(failure);
        const failing = cached({ groupBy: 'status' });
        await new Promise((resolve) => setImmediate(resolve));
        fail(new Error('connection lost'));
        await assert.rejects(failing, /connection lost/);
        assert.deepEqual(kept, []);
        void cached({ groupBy: 'roleName' });
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(asked.length, 2);
    });
});

describe('analytics time limits', () => {
    test('every analytics read carries the server time limit', () => {
        assert.equal(ANALYTICS_TIME_MS, 10_000);
        assert.equal(groupAssignments({}, 'status').options.maxTimeMS, ANALYTICS_TIME_MS);
        const page = pageAssignments({}, { sort: '-assignedAt', limit: 10 });
        assert.equal(page.getOptions().maxTimeMS, ANALYTICS_TIME_MS);
    });
});
