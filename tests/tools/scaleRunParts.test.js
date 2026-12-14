import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import sharp from 'sharp';
import {
    createStubFetch,
    installStubs,
    STUB_AVATAR,
    STUB_GUILD_ID,
    STUB_ROLE_ID,
    stubAvatar,
} from '../../tools/scale/discordStub.js';
import { createLoadRecord, EXIT_CODES, onStopSignal, stopChild, stopRun } from '../../tools/scale/load.js';
import { currentOperations, describeStatus, health, longOperations } from '../../tools/scale/status.js';

const sampler = (peaks = {}, samples = [], phasePeaks = {}) => ({
    peaks: () => peaks,
    phasePeaks: () => phasePeaks,
    samples: () => samples,
});

const fakeChild = (exitCode = null) => {
    const child = new EventEmitter();
    Object.assign(child, { exitCode, signalCode: null, kills: [] });
    child.kill = (signal) => {
        child.kills.push(signal);
        setImmediate(() => child.emit('exit', 0));
    };
    return child;
};

describe('the load record', () => {
    test('is written after every level, the ramp, every probe, memory sample and the finish, in order', async () => {
        const written = [];
        const record = createLoadRecord({ members: 20, workers: 1 }, async (value) => {
            await new Promise((resolve) => setImmediate(resolve));
            written.push(value);
        });
        const row = { connections: 1, rps: 5 };
        record.level(row, sampler());
        record.mix({ rows: [row], sustained: row }, sampler());
        record.probe('roster page', row, sampler());
        record.memory(sampler({ 11: 100 }, [{ at: 'now', primaryMiB: 50, workersMiB: { 11: 100 } }]));
        await record.finish(sampler({ 11: 120 }, [], { 'card cold': 120 }));
        assert.deepEqual(
            written.map(({ complete, mix, probes, workerRssMiB }) => [
                complete,
                mix.rows.length,
                Object.keys(probes),
                workerRssMiB,
            ]),
            [
                [false, 1, [], {}],
                [false, 1, [], {}],
                [false, 1, ['roster page'], {}],
                [false, 1, ['roster page'], { 11: 100 }],
                [true, 1, ['roster page'], { 11: 120 }],
            ],
        );
        assert.equal(written[3].memory.length, 1);
        assert.deepEqual(written[3].phaseRssMiB, {});
        assert.deepEqual(written[4].phaseRssMiB, { 'card cold': 120 });
        assert.deepEqual(written[0].mix.sustained, null);
        assert.deepEqual(written[1].mix.sustained, row);
    });

    test('keeps a copy of each write, so later changes do not reach an earlier one', async () => {
        const written = [];
        const record = createLoadRecord({ members: 1, workers: 1 }, (value) => written.push(value));
        await record.level({ connections: 1 }, sampler());
        await record.level({ connections: 2 }, sampler());
        assert.deepEqual(
            written.map(({ mix }) => mix.rows.length),
            [1, 2],
        );
    });
});

describe('stopping a load run', () => {
    test('listens for SIGINT and SIGTERM once each and passes the signal and context on', () => {
        const target = new EventEmitter();
        const calls = [];
        onStopSignal(target, (signal, context) => calls.push([signal, context]), 'context');
        target.emit('SIGTERM');
        target.emit('SIGTERM');
        target.emit('SIGINT');
        assert.deepEqual(calls, [
            ['SIGTERM', 'context'],
            ['SIGINT', 'context'],
        ]);
        assert.deepEqual(EXIT_CODES, { SIGINT: 130, SIGTERM: 143 });
    });

    test('marks the record stopped, stops the API, logs and exits with the signal code', async () => {
        const written = [];
        const record = createLoadRecord({ members: 1, workers: 1 }, (value) => written.push(value));
        const child = fakeChild();
        const logged = [];
        const exits = [];
        await stopRun('SIGINT', {
            record,
            sampler: sampler(),
            child,
            log: (fields) => logged.push(fields),
            exit: (code) => exits.push(code),
        });
        assert.equal(written.at(-1).stoppedBy, 'SIGINT');
        assert.equal(written.at(-1).complete, false);
        assert.deepEqual(child.kills, ['SIGTERM']);
        assert.deepEqual(logged, [{ event: 'scale.load_stopped', signal: 'SIGINT' }]);
        assert.deepEqual(exits, [130]);
    });

    test('leaves an API that already exited alone', async () => {
        const exited = fakeChild(0);
        await stopChild(exited);
        const killed = Object.assign(fakeChild(), { signalCode: 'SIGKILL' });
        await stopChild(killed);
        assert.deepEqual([exited.kills, killed.kills], [[], []]);
    });
});

describe('the Discord stub', () => {
    test('answers Discord and its avatar CDN after a delay, and refuses every other host', async () => {
        const avatar = Buffer.from('png');
        const stubFetch = createStubFetch(avatar, 0);
        const api = 'https://discord.com/api/v10';
        const roles = await (await stubFetch(`${api}/guilds/${STUB_GUILD_ID}/roles`)).json();
        assert.deepEqual(
            roles.map(({ id }) => id),
            [STUB_GUILD_ID, STUB_ROLE_ID],
        );
        const member = await (await stubFetch(`${api}/guilds/${STUB_GUILD_ID}/members/123456789012345678`)).json();
        assert.deepEqual(member.roles, [STUB_ROLE_ID]);
        assert.equal(member.user.avatar, STUB_AVATAR);
        const user = await (await stubFetch(new URL(`${api}/users/123456789012345678`))).json();
        assert.equal(user.id, '123456789012345678');
        assert.equal((await stubFetch(`${api}/guilds/${STUB_GUILD_ID}/members/`)).status, 404);
        assert.equal((await stubFetch(`${api}/channels/1`)).status, 404);
        const image = await stubFetch(`https://cdn.discordapp.com/avatars/1/${STUB_AVATAR}.png?size=512`);
        assert.equal(image.headers.get('content-type'), 'image/png');
        assert.deepEqual(Buffer.from(await image.arrayBuffer()), avatar);
        await assert.rejects(
            stubFetch('https://example.com/'),
            /refuses calls outside Discord: https:\/\/example\.com\//,
        );
    });

    test('the avatar is a 512 pixel PNG', async () => {
        const { format, width, height } = await sharp(await stubAvatar()).metadata();
        assert.deepEqual([format, width, height], ['png', 512, 512]);
    });

    test('replaces fetch, and stops the API primary when the load tool goes away', () => {
        const stubFetch = () => {};
        const scope = {};
        const proc = Object.assign(new EventEmitter(), { pid: 7, signals: [] });
        proc.kill = (pid, signal) => proc.signals.push([pid, signal]);
        installStubs(scope, proc, true, stubFetch);
        assert.equal(scope.fetch, stubFetch);
        proc.emit('disconnect');
        assert.deepEqual(proc.signals, [[7, 'SIGTERM']]);
        const worker = Object.assign(new EventEmitter(), {
            kill: () => assert.fail('a worker is left to its primary'),
        });
        installStubs({}, worker, false, stubFetch);
        worker.emit('disconnect');
    });
});

describe('the stub preload', () => {
    test('installs the stub fetch in the process that imports it', async (t) => {
        const original = globalThis.fetch;
        const listeners = process.listeners('disconnect');
        t.after(() => {
            globalThis.fetch = original;
            for (const listener of process.listeners('disconnect')) {
                if (!listeners.includes(listener)) process.removeListener('disconnect', listener);
            }
        });
        await import('../../tools/scale/stubPreload.js');
        assert.notEqual(globalThis.fetch, original);
        assert.equal(process.listenerCount('disconnect'), listeners.length + 1);
        await assert.rejects(globalThis.fetch('https://example.com/'), /refuses calls outside Discord/);
    });
});

describe('long MongoDB calls in the status view', () => {
    const state = {
        phase: 'seeding tasks',
        step: '1m',
        updatedAt: '2026-12-06T10:00:00.000Z',
        startedAt: '2026-12-06T09:00:00.000Z',
        pid: 42,
    };
    const late = Date.parse(state.updatedAt) + 10 * 60_000;

    test('lists calls on the scratch database with their progress and running time', () => {
        const lines = longOperations(
            [
                {
                    op: 'command',
                    ns: 'sekai_scale.assignments',
                    msg: 'Index Build: scanning collection',
                    progress: { done: 47, total: 100 },
                    secs_running: 1500,
                },
                { op: 'query', ns: 'sekai_scale.users' },
                { op: 'command', ns: 'admin.$cmd', secs_running: 9 },
                { op: 'none' },
            ],
            'sekai_scale',
        );
        assert.deepEqual(lines, [
            'Index Build: scanning collection on sekai_scale.assignments 47.0%, 25 min so far',
            'query on sekai_scale.users, 0 min so far',
        ]);
    });

    test('a run waiting on one is running, not stalled, and shows it', () => {
        assert.match(health(state, late, true, true), /^running: waiting on a long MongoDB call/);
        assert.match(health(state, late, true), /^STALLED/);
        const lines = describeStatus({
            state,
            results: [],
            now: late,
            alive: true,
            freeBytes: null,
            container: null,
            operations: ['Index Build on sekai_scale.assignments 47.0%, 25 min so far'],
        });
        assert.ok(lines.includes('mongo op   Index Build on sekai_scale.assignments 47.0%, 25 min so far'));
    });

    test('reads currentOp once and closes the connection, even when the command fails', async () => {
        const connection = (command) => {
            const opened = { closed: 0 };
            opened.db = { databaseName: 'sekai_scale', admin: () => ({ command }) };
            opened.close = async () => {
                opened.closed += 1;
            };
            return opened;
        };
        const working = connection(async () => ({ inprog: [{ op: 'query', ns: 'sekai_scale.users' }] }));
        assert.deepEqual(await currentOperations(working), ['query on sekai_scale.users, 0 min so far']);
        const failing = connection(async () => {
            throw new Error('not allowed');
        });
        await assert.rejects(currentOperations(failing), /not allowed/);
        assert.deepEqual([working.closed, failing.closed], [1, 1]);
    });
});
