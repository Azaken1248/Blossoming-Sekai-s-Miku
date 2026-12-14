import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { scratchDatabase } from '../../tools/scale/guard.js';
import { percentile, STEPS, stepsFrom, summarise } from '../../tools/scale/plan.js';
import { auditAt, discordIdOf, idOf, isPublic, memberAt, ownerOf, taskAt, unit } from '../../tools/scale/fixtures.js';
import { createRate, insertRange, onlyDuplicates } from '../../tools/scale/seed.js';
import { containerStats, describeStatus, health } from '../../tools/scale/status.js';
import {
    apiCommand,
    childPids,
    createRssSampler,
    levelsFrom,
    mixFor,
    overLimit,
    probesFor,
    ramp,
    rssMiB,
    summaryOf,
} from '../../tools/scale/load.js';
import { examined, timeRead } from '../../tools/scale/reads.js';

const ANCHOR = new Date(Date.UTC(2026, 11, 6));

describe('the scratch database guard', () => {
    test('accepts only a sekai_scale database on this machine', () => {
        assert.equal(scratchDatabase('mongodb://127.0.0.1:27099/sekai_scale?directConnection=true'), 'sekai_scale');
        assert.equal(scratchDatabase('mongodb://localhost/sekai_scale_2'), 'sekai_scale_2');
        assert.throws(() => scratchDatabase('not an address'), /not a single-host/);
        assert.throws(() => scratchDatabase('mongodb+srv://127.0.0.1/sekai_scale'), /refusing mongodb\+srv:/);
        assert.throws(() => scratchDatabase('mongodb://db.example/sekai_scale'), /refusing host db.example/);
        assert.throws(() => scratchDatabase('mongodb://127.0.0.1/sekai'), /refusing database "sekai"/);
    });
});

describe('the step plan', () => {
    test('defaults to three tenfold steps and parses custom ones that only grow', () => {
        assert.equal(stepsFrom(undefined), STEPS);
        assert.deepEqual(stepsFrom('10:100,20:100'), [
            { name: '10m-100t', members: 10, tasks: 100 },
            { name: '20m-100t', members: 20, tasks: 100 },
        ]);
        assert.throws(() => stepsFrom('10:x'), /whole numbers/);
        assert.throws(() => stepsFrom('0:10'), /whole numbers/);
        assert.throws(() => stepsFrom('10:100,5:100'), /must not shrink/);
        assert.throws(() => stepsFrom('10:100,10:50'), /must not shrink/);
    });

    test('summarises timings with nearest-rank percentiles', () => {
        assert.equal(percentile([], 0.5), null);
        assert.deepEqual(summarise([]), { runs: 0, p50: null, p95: null, max: null });
        assert.deepEqual(summarise([3.04, 1, 2]), { runs: 3, p50: 2, p95: 3, max: 3 });
    });
});

describe('the fixtures', () => {
    test('are the same on every call and spread across every case', () => {
        assert.deepEqual(memberAt(7, ANCHOR), memberAt(7, ANCHOR));
        assert.ok(unit(1, 1) >= 0 && unit(1, 1) < 1);
        assert.equal(idOf('task', 255).toString(), '5ca1e00100000000000000ff');
        assert.equal(discordIdOf(3), '200000000000000003');
        assert.deepEqual([isPublic(2), isPublic(3)], [true, false]);
        const members = Array.from({ length: 3000 }, (_, index) => memberAt(index, ANCHOR));
        assert.deepEqual(new Set(members.map(({ strikes }) => strikes)), new Set([0, 1, 2, 3]));
        assert.ok(members.some(({ isDeboarded, deboardedAt }) => isDeboarded && deboardedAt < ANCHOR));
        assert.ok(members.some(({ isOnHiatus }) => isOnHiatus));
    });

    test('give tasks owners from their own step and cover every status and deadline kind', () => {
        const steps = [
            { members: 10, tasks: 100 },
            { members: 1000, tasks: 1_000_000 },
        ];
        assert.ok(ownerOf(99, steps) < 10);
        const seen = new Set();
        for (let index = 0; index < 200_000 && seen.size < 6; index += 1) {
            const task = taskAt(index, ANCHOR, steps);
            seen.add(task.status);
            if (task.status === 'PENDING') seen.add(task.deadline < ANCHOR ? 'overdue' : 'upcoming');
            if (task.status === 'LATE') assert.equal(task.lateStrikes, 1);
            assert.equal(task.hasExtended, undefined);
            assert.deepEqual([task.createdAt, task.updatedAt], [task.assignedAt, task.assignedAt]);
        }
        assert.deepEqual(seen, new Set(['PENDING', 'LATE', 'EXCUSED', 'COMPLETED', 'overdue', 'upcoming']));
        const event = auditAt(25, ANCHOR, 10);
        assert.equal(event.target.discordId, discordIdOf(2));
        assert.ok(event.at <= ANCHOR);
    });
});

describe('the seeder', () => {
    test('skips duplicate rows so a batch can be repeated, and stops on anything else', async () => {
        assert.equal(onlyDuplicates(undefined), false);
        assert.equal(onlyDuplicates({ writeErrors: [] }), false);
        assert.equal(onlyDuplicates({ writeErrors: [{ code: 11000 }, { code: 121 }] }), false);
        const inserted = [];
        const ends = [];
        let calls = 0;
        const collection = {
            insertMany: async (documents) => {
                calls += 1;
                inserted.push(...documents);
                if (calls === 1) throw Object.assign(new Error('dup'), { writeErrors: [{ code: 11000 }] });
            },
        };
        await insertRange({
            collection,
            from: 2,
            to: 7,
            make: (index) => index,
            batch: 2,
            onBatch: (end) => ends.push(end),
        });
        assert.deepEqual(
            [inserted, ends],
            [
                [2, 3, 4, 5, 6],
                [4, 6, 7],
            ],
        );
        const broken = { insertMany: () => Promise.reject(new Error('disk full')) };
        await assert.rejects(
            insertRange({ collection: broken, from: 0, to: 1, make: Number, batch: 1, onBatch: () => {} }),
            /disk full/,
        );
    });

    test('reports a rate over the last minute and an ETA once there is one', () => {
        let now = 0;
        const rate = createRate(() => now, 60_000);
        assert.deepEqual(rate(0, 100), { perSecond: 0, etaSeconds: null });
        now = 10_000;
        assert.deepEqual(rate(10, 100), { perSecond: 1, etaSeconds: 90 });
        now = 100_000;
        assert.deepEqual(rate(40, 100), { perSecond: 0, etaSeconds: 180 });
    });
});

describe('the status view', () => {
    const state = {
        phase: 'seeding tasks',
        step: '10k',
        done: 500,
        target: 1000,
        perSecond: 20,
        etaSeconds: 25,
        updatedAt: '2026-12-06T10:00:00.000Z',
        startedAt: '2026-12-06T09:00:00.000Z',
        pid: 42,
    };
    const now = Date.parse(state.updatedAt);

    test('says whether the run is finished, running, stalled or stopped', () => {
        assert.equal(health({ ...state, phase: 'done' }, now, false), 'finished');
        assert.match(health(state, now, false), /^STOPPED/);
        assert.match(health(state, now + 3 * 60_000, true), /^STALLED/);
        assert.equal(health(state, now + 60_000, true), 'running');
    });

    test('shows progress, rate, ETA, finished steps, disk and the database container', () => {
        assert.deepEqual(describeStatus({ state: null }), ['No run has written state here yet.']);
        const lines = describeStatus({
            state,
            results: [{ step: { name: '10k' } }],
            now,
            alive: true,
            freeBytes: 2 * 1024 ** 3,
            container: 'cpu 50%',
        });
        assert.ok(lines.includes('progress   500 / 1,000 (50.0%), 20/s, 0 min left'));
        assert.ok(lines.includes('steps done 10k'));
        assert.ok(lines.includes('disk free  2.0 GiB'));
        assert.ok(lines.includes('mongo      cpu 50%'));
        const quiet = describeStatus({
            state: { ...state, done: undefined, read: 'open tasks', phase: 'timing hot reads' },
            results: [],
            now,
            alive: true,
            freeBytes: null,
            container: null,
        });
        assert.ok(quiet.includes('phase      timing hot reads (open tasks)'));
        assert.ok(quiet.includes('steps done none yet'));
        assert.equal(quiet.length, 5);
        const long = describeStatus({
            state: { ...state, etaSeconds: 3 * 3600 },
            results: [],
            now,
            alive: true,
            freeBytes: null,
            container: null,
        });
        assert.ok(long.some((line) => line.endsWith('3.0 h left')));
        const unknown = describeStatus({
            state: { ...state, etaSeconds: null },
            results: [],
            now,
            alive: true,
            freeBytes: null,
            container: null,
        });
        assert.ok(unknown.some((line) => line.endsWith('measuring rate')));
    });

    test('reads the container numbers from docker and leaves them out when docker is missing', async () => {
        const calls = [];
        const run = async (command, args) => {
            calls.push([command, args.at(-1)]);
            return { stdout: 'cpu 1%\n' };
        };
        assert.equal(await containerStats(run, 'sekai-scale-mongo'), 'cpu 1%');
        assert.deepEqual(calls, [['docker', 'sekai-scale-mongo']]);
        assert.equal(await containerStats(() => Promise.reject(new Error('ENOENT')), 'x'), null);
    });
});

describe('the load plan', () => {
    test('uses public members only and spreads the mix over every route', () => {
        const probes = probesFor(1000);
        const paths = Object.values(probes).flatMap((requests) => requests.map(({ path }) => path));
        assert.ok(paths.every((path) => path.startsWith('/api/v1/')));
        assert.ok(new Set(probes['card cold'].map(({ path }) => path)).size > 50);
        const ids = paths.map((path) => /users\/(\d+)\//.exec(path)?.[1]).filter(Boolean);
        assert.ok(ids.every((id) => isPublic(Number(BigInt(id) - 200000000000000000n))));
        const mix = mixFor(1000, 12);
        assert.equal(new Set(mix.map(({ path }) => path.replace(/\d{18}/g, 'ID'))).size, 5);
        assert.equal(mix.filter(({ path }) => path.endsWith('card.png')).length, 2);
        assert.ok(mix.every(({ method }) => method === 'GET'));
    });

    test('ramps connections until latency or errors pass the limit and keeps the best passing level', async () => {
        const reported = [];
        const rows = {
            1: { rps: 10, p97_5: 5, errorShare: 0 },
            2: { rps: 30, p97_5: 9, errorShare: 0 },
            3: { rps: 25, p97_5: 12, errorShare: 0 },
            4: { rps: 20, p97_5: 400, errorShare: 0 },
        };
        const limits = { latencyMs: 250, errorShare: 0.01 };
        const result = await ramp({
            levels: [1, 2, 3, 4, 8],
            limits,
            measure: async (level) => rows[level],
            report: (row) => reported.push(row),
        });
        assert.equal(result.rows.length, 4);
        assert.equal(result.sustained, rows[2]);
        assert.equal(reported.length, 4);
        const failing = await ramp({
            levels: [1],
            limits,
            measure: async () => ({ rps: 5, p97_5: 1, errorShare: 0.5 }),
            report: () => {},
        });
        assert.equal(failing.sustained, null);
        assert.equal(overLimit({ p97_5: 251, errorShare: 0 }, limits), true);
        assert.deepEqual(levelsFrom('8,16'), [8, 16]);
        assert.throws(() => levelsFrom('8,zero'), /whole numbers/);
    });

    test('reduces an autocannon result to rate, percentiles, status codes and the share of sent requests that failed', () => {
        const result = {
            connections: 8,
            requests: { average: 99.6, total: 190, sent: 200 },
            latency: { p50: 1, p90: 2, p97_5: 3, p99: 4 },
            non2xx: 1,
            errors: 1,
            timeouts: 1,
            statusCodeStats: { 200: { count: 189 }, 503: { count: 1 } },
        };
        assert.deepEqual(summaryOf(result), {
            connections: 8,
            rps: 100,
            p50: 1,
            p90: 2,
            p97_5: 3,
            p99: 4,
            failed: 2,
            timeouts: 1,
            statusCodes: { 200: 189, 503: 1 },
            errorShare: 0.01,
        });
        const nothing = summaryOf({
            ...result,
            requests: { average: 0, total: 0, sent: 0 },
            statusCodeStats: undefined,
        });
        assert.deepEqual([nothing.errorShare, nothing.statusCodes], [1, {}]);
    });

    test('pins the API to chosen cores only when asked', () => {
        assert.deepEqual(apiCommand('node', ['api.js'], undefined), ['node', 'api.js']);
        assert.deepEqual(apiCommand('node', ['--import', 'stub.js', 'api.js'], '0-2'), [
            'taskset',
            '-c',
            '0-2',
            'node',
            '--import',
            'stub.js',
            'api.js',
        ]);
    });

    test('samples the peak memory of each API worker from /proc', async () => {
        const files = {
            '/proc/10/task/10/children': '11 12 ',
            '/proc/11/status': 'Name: node\nVmRSS:\t  204800 kB\n',
            '/proc/12/status': 'Name: node\n',
        };
        const read = async (file) => {
            if (!(file in files)) throw new Error('ENOENT');
            return files[file];
        };
        assert.deepEqual(await childPids(99, read), []);
        assert.equal(await rssMiB(13, read), null);
        const sampler = createRssSampler(10, read);
        await sampler.sample();
        sampler.phase('card cold');
        files['/proc/11/status'] = 'VmRSS:\t  102400 kB\n';
        await sampler.sample();
        files['/proc/11/status'] = 'VmRSS:\t  153600 kB\n';
        await sampler.sample();
        assert.deepEqual(sampler.peaks(), { 11: 200 });
        assert.deepEqual(sampler.phasePeaks(), { starting: 200, 'card cold': 150 });
        assert.deepEqual(
            sampler.samples().map(({ phase, primaryMiB, workersMiB }) => [phase, primaryMiB, workersMiB]),
            [
                ['starting', null, { 11: 200 }],
                ['card cold', null, { 11: 100 }],
                ['card cold', null, { 11: 150 }],
            ],
        );
        assert.match(sampler.samples()[0].at, /^\d{4}-\d\d-\d\dT/);
    });
});

describe('reading timings', () => {
    test('keeps the samples taken before a read fails and says why it failed', async () => {
        let calls = 0;
        const flaky = async () => {
            calls += 1;
            if (calls === 2) throw new Error('too big');
        };
        const timing = await timeRead(flaky, [{}, {}, {}]);
        assert.deepEqual([timing.runs, timing.error], [1, 'too big']);
        const odd = await timeRead(() => Promise.reject('plain'), [{}]);
        assert.equal(odd.error, 'plain');
    });
});

describe('profiling a read', () => {
    const fakeDb = (operations) => {
        const commands = [];
        return {
            commands,
            command: async (command) => commands.push(command.profile),
            collection: () => ({ drop: async () => true, find: () => ({ toArray: async () => operations }) }),
        };
    };

    test('takes the most examined by any operation and spots a collection scan', async () => {
        const db = fakeDb([
            { planSummary: 'IXSCAN { a: 1 }', docsExamined: 4, keysExamined: 9 },
            { planSummary: 'COLLSCAN' },
        ]);
        assert.deepEqual(await examined(db, async () => {}), {
            docsExamined: 4,
            keysExamined: 9,
            collectionScan: true,
        });
        assert.deepEqual(db.commands, [0, 2, 0]);
    });

    test('gives nothing for a read that fails, and still turns the profiler off', async () => {
        const db = fakeDb([]);
        assert.equal(await examined(db, () => Promise.reject(new Error('too big'))), null);
        assert.deepEqual(db.commands, [0, 2, 0]);
    });
});
