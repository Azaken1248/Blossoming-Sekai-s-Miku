import { test } from 'node:test';
import assert from 'node:assert/strict';
import { constants, getCompileCacheDir } from 'node:module';
import { fileURLToPath } from 'node:url';
import { COMPILE_CACHE_DIRECTORY, useCompileCache } from '../../Runtime/compileCache.ts';
import { captureLogs } from '../support/logs.js';

const { FAILED, ENABLED } = constants.compileCacheStatus;

test('keeps the compile cache in the ignored .cache folder at the project root', () => {
    assert.equal(COMPILE_CACHE_DIRECTORY, fileURLToPath(new URL('../../.cache/compile', import.meta.url)));
});

test('turns the cache on quietly and is left off while tests measure coverage', (t) => {
    const logs = captureLogs(t);
    const asked = [];
    useCompileCache((directory) => {
        asked.push(directory);
        return { status: ENABLED, directory };
    });
    useCompileCache();
    assert.deepEqual(asked, [COMPILE_CACHE_DIRECTORY]);
    assert.equal(process.env.NODE_DISABLE_COMPILE_CACHE, '1');
    assert.equal(getCompileCacheDir(), undefined);
    assert.deepEqual(logs.lines, []);
});

test('warns and carries on when the cache folder cannot be used', (t) => {
    const logs = captureLogs(t);
    useCompileCache(() => ({ status: FAILED, message: 'EACCES' }), '/read-only/cache');
    assert.deepEqual(
        logs.lines.map(({ level, event, directory, reason }) => ({ level, event, directory, reason })),
        [{ level: 'warn', event: 'compile_cache.failed', directory: '/read-only/cache', reason: 'EACCES' }],
    );
});
