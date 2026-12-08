import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { needsRedis, REDIS_TEST_URL } from '../support/redis.js';

const run = promisify(execFile);
const tool = (name) => fileURLToPath(new URL(`../../tools/${name}`, import.meta.url));
const ENVIRONMENT = new URL('../support/environment.js', import.meta.url).href;
const node = (script, args, flags = [], env = process.env) =>
    run(process.execPath, [...flags, '--import', ENVIRONMENT, tool(script), ...args], { env });
const withRedis = { ...process.env, SCALE_REDIS_URL: REDIS_TEST_URL };
const events = (stdout) =>
    stdout
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line));

let server;
let uri;
let out;

before(async () => {
    server = await MongoMemoryReplSet.create({
        replSet: { count: 1, storageEngine: 'wiredTiger' },
        instanceOpts: [{ launchTimeout: 60_000 }],
    });
    uri = server.getUri('sekai_scale_test');
    out = await mkdtemp(path.join(os.tmpdir(), 'sekai-scale-'));
});

after(async () => {
    await server.stop();
    await rm(out, { recursive: true, force: true });
});

describe('the scale harness', () => {
    test('refuses to start without its arguments', async () => {
        for (const script of ['scale-run.js', 'scale-status.js', 'scale-report.js', 'scale-load.js']) {
            await assert.rejects(node(script, []), /usage: /);
        }
        await assert.rejects(node('scale-bot.js', ['--out', out]), /--expose-gc/);
        await assert.rejects(node('scale-bot.js', [], ['--expose-gc']), /usage: /);
    });

    test('refuses to load-test a scratch database with no members', async () => {
        const empty = server.getUri('sekai_scale_empty');
        await assert.rejects(
            node('scale-load.js', ['--uri', empty, '--out', out], [], {
                ...process.env,
                SCALE_REDIS_URL: 'redis://127.0.0.1:1',
            }),
            /no members/,
        );
    });

    test(
        'seeds and measures each step, resumes past finished steps, and reports status',
        { timeout: 300_000 },
        async () => {
            const args = [
                '--uri',
                uri,
                '--out',
                out,
                '--steps',
                '20:300,20:600',
                '--batch',
                '128',
                '--runs',
                '3',
                '--audit-per-member',
                '2',
            ];
            const first = events((await node('scale-run.js', args)).stdout);
            assert.deepEqual(
                first.filter(({ event }) => event === 'scale.step_done').map(({ step }) => step),
                ['20m-300t', '20m-600t'],
            );
            const result = JSON.parse(await readFile(path.join(out, 'results', '20m-600t.json'), 'utf8'));
            assert.deepEqual(result.sizes.counts, { users: 20, assignments: 600, auditevents: 40 });
            assert.ok(Object.values(result.hot).every((read) => read.runs === 3 && !read.error));
            assert.ok(Object.values(result.hot).every((read) => typeof read.collectionScan === 'boolean'));
            assert.ok(Object.values(result.hot).every((read) => typeof read.coldP95 === 'number'));
            assert.equal(result.scheduler.overdue.runs, 1);
            assert.ok(result.pending > 0);

            const again = events((await node('scale-run.js', args)).stdout);
            assert.ok(!again.some(({ event }) => event === 'scale.step_done'));
            assert.equal(again.at(-1).phase, 'done');

            const finished = (
                await node('scale-status.js', ['--out', out, '--container', 'sekai-scale-test-missing', '--uri', uri])
            ).stdout;
            assert.match(finished, /^state {6}finished$/m);
            assert.match(finished, /^steps done 20m-300t, 20m-600t$/m);
            assert.match(finished, /^disk free {2}\d/m);
            assert.doesNotMatch(finished, /^mongo/m);
        },
    );

    test('flags a run whose process is gone and one that is still alive', async () => {
        const state = JSON.parse(await readFile(path.join(out, 'state.json'), 'utf8'));
        const other = path.join(out, 'other');
        for (const [pid, expected] of [
            [2 ** 22 + 7, /^state {6}STOPPED/m],
            [process.pid, /^state {6}running$/m],
        ]) {
            await rm(other, { recursive: true, force: true });
            await mkdir(other, { recursive: true });
            await writeFile(
                path.join(other, 'state.json'),
                JSON.stringify({ ...state, phase: 'seeding tasks', pid, updatedAt: new Date().toISOString() }),
            );
            assert.match((await node('scale-status.js', ['--out', other])).stdout, expected);
        }
        assert.match(
            (await node('scale-status.js', ['--out', path.join(out, 'missing')])).stdout,
            /No run has written state/,
        );
    });

    test('measures bot memory with the member cache limits', { timeout: 120_000 }, async () => {
        const { stdout } = await node('scale-bot.js', ['--out', out, '--checkpoints', '500,1500'], ['--expose-gc']);
        assert.equal(events(stdout).length, 4);
        const bot = JSON.parse(await readFile(path.join(out, 'bot.json'), 'utf8'));
        assert.deepEqual(
            bot.rows.map(({ label, cachedMembers }) => [label, cachedMembers]),
            [
                ['empty', 0],
                ['500 members seen', 500],
                ['1500 members seen', 1000],
                ['after an idle sweep', 0],
            ],
        );
    });

    test('load-tests the API on the seeded data', { skip: needsRedis, timeout: 240_000 }, async () => {
        const args = ['--uri', uri, '--out', out, '--workers', '1', '--levels', '1,2', '--latency-ms', '5000'];
        const { stdout } = await node(
            'scale-load.js',
            [
                ...args,
                '--seconds',
                '1',
                '--probe-seconds',
                '1',
                '--probe-connections',
                '1',
                '--port',
                '2096',
                '--memory-seconds',
                '1',
            ],
            [],
            withRedis,
        );
        assert.equal(events(stdout).at(-1).event, 'scale.load_done');
        const load = JSON.parse(await readFile(path.join(out, 'load.json'), 'utf8'));
        assert.equal(load.members, 20);
        assert.deepEqual([load.complete, load.stoppedBy], [true, null]);
        assert.ok(load.memory.length > 0, 'memory was sampled during the run');
        assert.equal(load.mix.rows.length, 2, JSON.stringify(load.mix.rows));
        assert.ok(
            load.mix.rows.every((row) => row.rps > 0 && row.failed === 0),
            JSON.stringify(load.mix.rows),
        );
        assert.ok(
            Object.values(load.probes).every((row) => row.failed === 0),
            JSON.stringify(load.probes),
        );
    });

    test(
        'a load run stopped with SIGINT keeps what it measured and stops the API it started',
        { skip: needsRedis || (process.platform === 'win32' && 'signals cannot be sent on Windows'), timeout: 240_000 },
        async () => {
            const stopped = path.join(out, 'stopped');
            const args = ['--uri', uri, '--out', stopped, '--workers', '1', '--levels', '1,1,1,1', '--seconds', '30'];
            const child = spawn(
                process.execPath,
                ['--import', ENVIRONMENT, tool('scale-load.js'), ...args, '--port', '2095'],
                {
                    env: withRedis,
                    stdio: ['ignore', 'pipe', 'inherit'],
                },
            );
            let text = '';
            child.stdout.on('data', (chunk) => {
                text += chunk;
                if (text.includes('scale.load_ready') && !child.killed) child.kill('SIGINT');
            });
            const [code] = await once(child, 'exit');
            assert.equal(code, 130);
            assert.equal(events(text).at(-1).event, 'scale.load_stopped');
            const load = JSON.parse(await readFile(path.join(stopped, 'load.json'), 'utf8'));
            assert.deepEqual([load.complete, load.stoppedBy], [false, 'SIGINT']);
            await assert.rejects(fetch('http://127.0.0.1:2095/health/live'));
        },
    );

    test(
        'the API stops itself when the load tool is killed outright',
        { skip: needsRedis, timeout: 240_000 },
        async () => {
            const args = [
                '--uri',
                uri,
                '--out',
                path.join(out, 'killed'),
                '--workers',
                '1',
                '--levels',
                '1',
                '--seconds',
                '30',
            ];
            const child = spawn(
                process.execPath,
                ['--import', ENVIRONMENT, tool('scale-load.js'), ...args, '--port', '2094'],
                {
                    env: withRedis,
                    stdio: ['ignore', 'pipe', 'inherit'],
                },
            );
            let text = '';
            child.stdout.on('data', (chunk) => {
                text += chunk;
                if (text.includes('scale.load_ready') && !child.killed) child.kill('SIGKILL');
            });
            await once(child, 'exit');
            const apiPid = events(text).find(({ event }) => event === 'scale.load_ready').pid;
            const deadline = Date.now() + 30_000;
            const alive = () => {
                try {
                    process.kill(apiPid, 0);
                    return true;
                } catch {
                    return false;
                }
            };
            while (alive() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 200));
            assert.equal(alive(), false, 'the API outlived the load tool');
        },
    );

    test('writes a markdown report from everything measured', async () => {
        const { stdout } = await node('scale-report.js', ['--out', out]);
        assert.match(stdout, /^Wrote .*report\.md/);
        const report = await readFile(path.join(out, 'report.md'), 'utf8');
        assert.match(report, /^# Scale proof/);
        assert.match(report, /### 20m-600t: 20 members, 600 tasks/);
        assert.match(report, /## Bot memory\n\nPeak heap/);
    });
});
