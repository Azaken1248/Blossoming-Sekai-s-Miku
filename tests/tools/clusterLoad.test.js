import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { needsRedis, REDIS_TEST_URL } from '../support/redis.js';

const run = promisify(execFile);
const SCRIPT = fileURLToPath(new URL('../../tools/cluster-load.js', import.meta.url));
const ENVIRONMENT = new URL('../support/environment.js', import.meta.url).href;

test(
    'the cluster load run starts API workers that share Redis and measures each route',
    { skip: needsRedis, timeout: 180_000 },
    async () => {
        const { stdout } = await run(process.execPath, [
            '--import',
            ENVIRONMENT,
            SCRIPT,
            '--workers',
            '1,2',
            '--seconds',
            '1',
            '--threads',
            '1',
            '--connections',
            '4',
            '--members',
            '30',
            '--port',
            '2098',
            '--redis',
            REDIS_TEST_URL,
        ]);
        assert.match(stdout, /^cores \d+, 1s per run, 4 connections from 1 load threads/);
        const rows = stdout.split('\n').filter((line) => /│ \d+\s+│ [12]\s+│/.test(line));
        assert.equal(rows.length, 6);
        for (const row of rows) {
            const [, , workers, path, rps, , , failed, codes] = row.split('│').map((cell) => cell.trim());
            assert.ok(['1', '2'].includes(workers));
            assert.match(path, /^'\/(health|api)/);
            assert.ok(Number(rps) > 0, row);
            assert.equal(failed, '0', row);
            assert.equal(codes, "'200'", row);
        }
    },
);
