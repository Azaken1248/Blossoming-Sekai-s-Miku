import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { renderReport } from '../../tools/scale/report.js';

describe('the report', () => {
    const hot = {
        'open tasks': { runs: 2, p50: 1, p95: 2, max: 3, docsExamined: 5, keysExamined: 5, collectionScan: false },
        'free members': {
            runs: 1,
            p50: null,
            p95: null,
            max: null,
            docsExamined: undefined,
            keysExamined: undefined,
            collectionScan: true,
        },
    };
    const result = (members, tasks, schedulerMax) => ({
        step: { name: `${String(members)}`, members, tasks },
        seedMs: 120_000,
        sizes: { dataBytes: 1024 ** 2, storageBytes: 2 * 1024 ** 2, indexBytes: 1024 ** 2 },
        hot,
        passes: { 'free members list': { p50: null, max: null, error: 'too big' } },
        scheduler: { overdue: { p50: 1, max: schedulerMax }, 'late notices': { p50: null, max: null } },
        pending: 3,
    });

    test('says what has not run yet', () => {
        const text = renderReport({ results: [], load: null, bot: null });
        assert.match(text, /No step has finished yet/);
        assert.equal(text.match(/Not run yet/g).length, 2);
    });

    test('compares every measurement with its target', () => {
        const load = {
            workers: 3,
            members: 1_000_000,
            mix: {
                rows: [{ connections: 8, rps: 2500, p50: 1, p90: 2, p97_5: 3, p99: 4, failed: 0 }],
                sustained: { rps: 2500 },
            },
            probes: { 'roster page': { rps: 900, p50: 1, p97_5: 2, failed: 0 } },
            workerRssMiB: { 11: 300 },
        };
        const bot = {
            membersKept: 1000,
            peakHeapMiB: 80,
            rows: [{ label: 'empty', heapMiB: 20, rssMiB: 60, cachedMembers: 0, cachedUsers: 0 }],
        };
        const text = renderReport({ results: [result(10, 100, 5), result(1_000_000, 100_000_000, 20_000)], load, bot });
        assert.match(text, /reached 1,000,000 members and 100,000,000 tasks \(target 1,000,000 and 100,000,000, met\)/);
        assert.match(text, /\| free members \| n\/a \| n\/a \| n\/a \| n\/a \| n\/a \| \*\*yes\*\* \|/);
        assert.match(text, /20,000 ms for all three scans \(target under 10,000 ms, \*\*missed\*\*\)/);
        assert.match(text, /2,500 rps \(target 2,000, met\)/);
        assert.match(text, /Peak worker memory 300 MiB/);
        assert.match(text, /\| free members list \| n\/a \| n\/a \| too big \|/);
        assert.match(text, /Peak heap 80 MiB/);
        const short = renderReport({
            results: [result(10, 100, 5)],
            load: { ...load, mix: { rows: [], sustained: null }, workerRssMiB: {} },
            bot,
        });
        assert.match(short, /target 1,000,000 and 100,000,000, \*\*missed\*\*/);
        assert.match(short, /: 0 rps \(target 2,000, \*\*missed\*\*\)/);
    });
});
