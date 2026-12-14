import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { CAPACITY_PROBES, GATE, gateChecks, renderGate } from '../../tools/scale/gate.js';

const run = promisify(execFile);
const CLI = fileURLToPath(new URL('../../tools/scale-gate.js', import.meta.url));

const read = (fields = {}) => ({ p50: 1, p95: 20, max: 30, collectionScan: false, ...fields });
const step = (fields = {}) => ({
    step: { name: '10k', members: 10_000, tasks: 1_000_000 },
    hot: { 'member by id': read(), 'task groups': read({ p95: 60 }), 'member search': read({ p95: null }) },
    passes: { 'analytics by role': { p50: 5_000, max: 5_000 } },
    scheduler: {
        'due reminders': { p50: 300, max: 300 },
        overdue: { p50: 20, max: 20 },
        'late notices': { max: null },
    },
    ...fields,
});
const probe = (fields = {}) => ({ rps: 300, p50: 20, p97_5: 120, failed: 0, errorShare: 0, ...fields });
const load = (fields = {}) => ({
    complete: true,
    workers: 3,
    members: 10_000,
    mix: { rows: [], sustained: { rps: 812 } },
    probes: { roster: probe(), summary: probe() },
    workerRssMiB: { 1: 200, 2: 240 },
    ...fields,
});
const bot = (fields = {}) => ({ peakHeapMiB: 32, membersKept: 1000, rows: [], ...fields });
const healthy = () => ({ results: [step()], load: load(), bot: bot() });
const failed = (checks) => checks.filter((item) => !item.ok).map((item) => item.name);

describe('the weekly load gate', () => {
    test('allows twice the targets for speed and the exact targets for memory', () => {
        assert.deepEqual(GATE, {
            hotP95Ms: 200,
            schedulerMs: 20_000,
            routeP97_5Ms: 500,
            errorShare: 0.01,
            workerRssMiB: 512,
            botHeapMiB: 1024,
        });
    });

    test('a healthy run passes every check and names what it measured', () => {
        const checks = gateChecks(healthy());
        assert.deepEqual(failed(checks), []);
        assert.equal(checks.length, 10);
        const detail = Object.fromEntries(checks.map((item) => [item.name, item.detail]));
        assert.equal(detail['10k: no read scans a collection'], '3 reads');
        assert.equal(detail['10k: slowest hot read p95 under 200 ms'], 'task groups 60 ms');
        assert.equal(detail['10k: scheduler scans under 20000 ms'], '320 ms');
        assert.equal(detail['API worker memory under 512 MiB, outside capacity probes'], '240 MiB');
        const memoryOf = (phaseRssMiB) =>
            gateChecks({ ...healthy(), load: load({ workerRssMiB: { 1: 600 }, phaseRssMiB }) }).find(
                (item) => item.name === 'API worker memory under 512 MiB, outside capacity probes',
            );
        assert.deepEqual(memoryOf({ 'mixed load, 8 connections': 200, roster: 300, 'card cold': 600 }), {
            name: 'API worker memory under 512 MiB, outside capacity probes',
            ok: true,
            detail: '300 MiB during roster',
        });
        assert.equal(memoryOf({ roster: 520, 'card cold': 600 }).ok, false);
        assert.equal(memoryOf({ 'card cold': 600 }).detail, 'not sampled');
        assert.equal(detail['bot heap under 1024 MiB'], '32 MiB');
    });

    test('a collection scan, a failed read or a slow read fails the step', () => {
        const checks = gateChecks({
            ...healthy(),
            results: [
                step({
                    hot: {
                        'member by id': read({ collectionScan: true }),
                        'task groups': read({ p95: 200 }),
                        'member search': read({ error: 'stopped' }),
                    },
                }),
            ],
        });
        assert.deepEqual(failed(checks), [
            '10k: no read scans a collection',
            '10k: every hot read finished',
            '10k: slowest hot read p95 under 200 ms',
        ]);
        const detail = Object.fromEntries(checks.map((item) => [item.name, item.detail]));
        assert.equal(detail['10k: no read scans a collection'], 'member by id');
        assert.equal(detail['10k: every hot read finished'], 'member search');
    });

    test('a stopped full pass or a slow scheduler fails the step', () => {
        const checks = gateChecks({
            ...healthy(),
            results: [
                step({
                    passes: { 'free members list': { error: 'over the 120 s budget' } },
                    scheduler: { 'due reminders': { max: 20_000 } },
                }),
            ],
        });
        assert.deepEqual(failed(checks), [
            '10k: every full pass and scheduler scan finished',
            '10k: scheduler scans under 20000 ms',
        ]);
        assert.equal(
            checks.find((item) => item.name === '10k: every full pass and scheduler scan finished').detail,
            'free members list: over the 120 s budget',
        );
    });

    test('a slow or failing route, a partial load run or a heavy worker fails the API checks', () => {
        const checks = gateChecks({
            ...healthy(),
            load: load({
                complete: false,
                probes: { roster: probe({ p97_5: 500 }), summary: probe({ errorShare: 0.02 }) },
                workerRssMiB: { 1: 512 },
            }),
        });
        assert.deepEqual(failed(checks), [
            'API load finished',
            'every route p97.5 under 500 ms',
            'every route under 1% failed answers',
            'API worker memory under 512 MiB, outside capacity probes',
        ]);
        const detail = Object.fromEntries(checks.map((item) => [item.name, item.detail]));
        assert.equal(detail['every route p97.5 under 500 ms'], 'roster 500 ms');
        assert.equal(detail['every route under 1% failed answers'], 'summary 2.0%');
    });

    test('a load run with no probes or memory samples, or a heavy bot, fails', () => {
        const checks = gateChecks({
            ...healthy(),
            load: load({ probes: {}, workerRssMiB: {} }),
            bot: bot({ peakHeapMiB: 1024 }),
        });
        assert.deepEqual(failed(checks), [
            'API load finished',
            'API worker memory under 512 MiB, outside capacity probes',
            'bot heap under 1024 MiB',
        ]);
        assert.equal(
            checks.find((item) => item.name === 'API worker memory under 512 MiB, outside capacity probes').detail,
            'not sampled',
        );
    });

    test('missing results, load or bot output fail rather than pass silently', () => {
        assert.deepEqual(failed(gateChecks({ results: [], load: null, bot: null })), [
            'a data step finished',
            'API load ran',
            'bot memory ran',
        ]);
    });

    test('throughput and cold cards are reported, never checked', () => {
        assert.deepEqual([...CAPACITY_PROBES], ['card cold']);
        const slowCards = load({
            mix: { rows: [], sustained: { rps: 1 } },
            probes: { roster: probe(), 'card cold': probe({ rps: 9, p97_5: 3_000 }) },
        });
        assert.deepEqual(failed(gateChecks({ ...healthy(), load: slowCards })), []);
        const text = renderGate(gateChecks({ ...healthy(), load: slowCards }), slowCards);
        assert.match(text, /Mixed load, report only: 1 rps kept under 250 ms p97\.5\./);
        assert.match(text, /card cold, report only: 9 a second, p97\.5 3000 ms\./);
        const withMemory = load({
            probes: { roster: probe(), 'card cold': probe() },
            phaseRssMiB: { roster: 240, 'card cold': 516 },
        });
        assert.match(
            renderGate(gateChecks({ ...healthy(), load: withMemory }), withMemory),
            /card cold, report only: 300 a second, p97\.5 120 ms, worker memory 516 MiB\./,
        );
        assert.match(
            renderGate([], load({ mix: { rows: [] } })),
            /Mixed load, report only: no level stayed under 250 ms p97\.5\./,
        );
        assert.doesNotMatch(renderGate([], load()), /card cold|allocator/);
        assert.match(renderGate([], load({ allocator: 'jemalloc' })), /API memory allocator: jemalloc\./);
    });

    test('the summary says whether it passed and lists every check', () => {
        const passing = renderGate(gateChecks(healthy()), load({ mix: { rows: [], sustained: { rps: 1_234 } } }));
        assert.match(passing, /^## Weekly load test\n\nPassed: 10 of 10 checks\./);
        assert.match(passing, /\| bot heap under 1024 MiB \| pass \| 32 MiB \|/);
        assert.match(passing, /Mixed load, report only: 1,234 rps kept under 250 ms p97\.5\./);
        const failing = renderGate(gateChecks({ results: [], load: null, bot: null }), null);
        assert.match(failing, /\*\*Failed\*\*: 0 of 3 checks\./);
        assert.match(failing, /\| API load ran \| \*\*fail\*\* \| no load\.json \|/);
        assert.match(failing, /Throughput, report only: the API load did not run\./);
    });
});

describe('npm run scale:gate', () => {
    const write = async (directory, name, value) => writeFile(path.join(directory, name), JSON.stringify(value));

    test('exits 0 on a healthy run and 1 on a failing one, printing the summary', async () => {
        const directory = await mkdtemp(path.join(tmpdir(), 'scale-gate-'));
        await mkdir(path.join(directory, 'results'));
        await write(path.join(directory, 'results'), '10k.json', step());
        await write(directory, 'load.json', load());
        await write(directory, 'bot.json', bot());
        const passed = await run(process.execPath, [CLI, '--out', directory]);
        assert.match(passed.stdout, /Passed: 10 of 10 checks/);

        await write(directory, 'bot.json', bot({ peakHeapMiB: 2048 }));
        await assert.rejects(run(process.execPath, [CLI, '--out', directory]), (error) => {
            assert.equal(error.code, 1);
            assert.match(error.stdout, /\*\*Failed\*\*: 9 of 10 checks/);
            return true;
        });
    });

    test('needs --out', async () => {
        await assert.rejects(run(process.execPath, [CLI]), /usage: npm run scale:gate -- --out DIRECTORY/);
    });
});
