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
    const warmed = Object.fromEntries(Object.entries(hot).map(([name, read]) => [name, { ...read, coldP95: 40 }]));
    const result = (members, tasks, schedulerMax, reads = hot) => ({
        step: { name: `${String(members)}`, members, tasks },
        seedMs: 120_000,
        sizes: { dataBytes: 1024 ** 2, storageBytes: 2 * 1024 ** 2, indexBytes: 1024 ** 2 },
        hot: reads,
        passes: { 'free members list': { p50: null, max: null, error: 'too big' } },
        scheduler: { overdue: { p50: 1, max: schedulerMax }, 'late notices': { p50: null, max: null } },
        pending: 3,
    });

    test('a scheduler scan stopped by its guard is not finished, never 0 ms', () => {
        const stopped = {
            ...result(1_000_000, 100_000_000, 7_704),
            scheduler: {
                'due reminders': { p50: null, max: null, error: 'stopped after 120 s' },
                overdue: { p50: 1, max: 7_704 },
            },
        };
        const text = renderReport({ results: [stopped], load: null, bot: null });
        assert.match(
            text,
            /Scheduler: not finished, due reminders stopped \(stopped after 120 s\); the finished scans took 7,704 ms \(target under 10,000 ms, \*\*missed\*\*\)/,
        );
        assert.doesNotMatch(text, /for all three scans/);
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
        const text = renderReport({
            results: [result(10, 100, 5), result(1_000_000, 100_000_000, 20_000, warmed)],
            load,
            bot,
        });
        assert.match(text, /reached 1,000,000 members and 100,000,000 tasks \(target 1,000,000 and 100,000,000, met\)/);
        assert.match(text, /\| free members \| n\/a \| n\/a \| n\/a \| n\/a \| n\/a \| n\/a \| \*\*yes\*\* \|/);
        assert.match(text, /\| open tasks \| 1 \| 2 \| 3 \| 40 \| 5 \| 5 \| no \|/);
        assert.match(text, /timed before the warm-up pass existed/);
        assert.match(text, /cold p95 is the first pass/);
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
        assert.doesNotMatch(short, /Partial run|Memory sampled/);
    });

    test('marks a partial load run and sums the memory samples', () => {
        const load = {
            workers: 3,
            members: 1_000_000,
            complete: false,
            stoppedBy: 'SIGTERM',
            mix: { rows: [{ connections: 8, rps: 100, p50: 1, p90: 2, p97_5: 3, p99: 4, failed: 0 }], sustained: null },
            probes: {
                'roster page': { rps: 900, p50: 1, p97_5: 2, failed: 0 },
                'card cold': {
                    rps: 5,
                    p50: 900,
                    p97_5: 2000,
                    failed: 12,
                    timeouts: 2,
                    statusCodes: { 200: 70, 503: 10 },
                },
            },
            workerRssMiB: { 11: 300 },
            memorySeconds: 1,
            allocator: 'jemalloc',
            phaseRssMiB: { 'mixed load, 8 connections': 250, 'card cold': 300 },
            memory: [
                { at: '2026-12-07T00:00:00.000Z', primaryMiB: 60, workersMiB: { 11: 200, 12: 250 } },
                { at: '2026-12-07T00:00:05.000Z', primaryMiB: null, workersMiB: { 11: 300 } },
            ],
        };
        const stopped = renderReport({ results: [], load, bot: null });
        assert.match(
            stopped,
            /\*\*Partial run\.\*\* It was stopped by SIGTERM after 1 load level\(s\) and 2 probe\(s\)/,
        );
        assert.match(stopped, /\| card cold \| 5 \| 900 \| 2,000 \| 12 \| 200: 70, 503: 10, timed out: 2 \|/);
        assert.match(stopped, /\| roster page \| 900 \| 1 \| 2 \| 0 \| {2}\|/);
        assert.match(stopped, /Memory sampled every 1 s and at the end of each phase, 2 samples: .* was 510 MiB\./);
        assert.match(
            stopped,
            /\| phase \| peak worker MiB \|\n\|---\|---\|\n\| mixed load, 8 connections \| 250 \|\n\| card cold \| 300 \|/,
        );
        const unphased = renderReport({
            results: [],
            load: { ...load, memorySeconds: undefined, phaseRssMiB: undefined },
            bot: null,
        });
        assert.match(unphased, /Memory sampled every 5 s/);
        assert.doesNotMatch(unphased, /peak worker MiB/);
        assert.match(stopped, /Memory allocator: jemalloc\./);
        assert.doesNotMatch(
            renderReport({ results: [], load: { ...load, allocator: undefined }, bot: null }),
            /allocator/,
        );
        const ended = renderReport({ results: [], load: { ...load, stoppedBy: null }, bot: null });
        assert.match(ended, /It ended before finishing after 1 load level/);
    });
});
