import { once } from 'node:events';
import { discordIdOf, unit } from './fixtures.js';

export const LIMITS = { latencyMs: 250, errorShare: 0.01 };

const publicMember = (members, draw) => {
    const index = Math.floor(unit(draw, 41) * members);
    return discordIdOf(index - (index % 2));
};

const get = (path) => ({ method: 'GET', path });

export const probesFor = (members) => {
    const member = publicMember(members, 0);
    return {
        'roster page': [get('/api/v1/users?limit=20')],
        'member summary': [get(`/api/v1/users/${member}/summary`)],
        'member history': [get(`/api/v1/users/${member}/history`)],
        'member tasks': [get(`/api/v1/users/${member}/tasks`)],
        'analytics stats': [get('/api/v1/analytics/stats')],
        'card warm': [get(`/api/v1/users/${member}/card.png`)],
        'card cold': Array.from({ length: 200 }, (_, draw) =>
            get(`/api/v1/users/${publicMember(members, draw + 1000)}/card.png`),
        ),
    };
};

export const mixFor = (members, size) =>
    Array.from({ length: size }, (_, draw) => {
        const member = publicMember(members, draw + 1);
        const paths = [
            '/api/v1/users?limit=20',
            `/api/v1/users/${member}/summary`,
            `/api/v1/users/${member}/history`,
            `/api/v1/users/${member}/tasks`,
            `/api/v1/users/${discordIdOf(0)}/card.png`,
        ];
        return get(paths[draw % paths.length]);
    });

const codesOf = (stats = {}) => Object.fromEntries(Object.entries(stats).map(([code, { count }]) => [code, count]));

export const summaryOf = (result) => {
    const sent = result.requests.sent;
    const failed = result.non2xx + result.errors;
    return {
        connections: result.connections,
        rps: Math.round(result.requests.average),
        p50: result.latency.p50,
        p90: result.latency.p90,
        p97_5: result.latency.p97_5,
        p99: result.latency.p99,
        failed,
        timeouts: result.timeouts,
        statusCodes: codesOf(result.statusCodeStats),
        errorShare: sent === 0 ? 1 : failed / sent,
    };
};

export const overLimit = (row, limits) => row.p97_5 > limits.latencyMs || row.errorShare > limits.errorShare;

export const ramp = async ({ levels, measure, limits, report }) => {
    const rows = [];
    for (const connections of levels) {
        const row = await measure(connections);
        rows.push(row);
        await report(row);
        if (overLimit(row, limits)) break;
    }
    const passing = rows.filter((row) => !overLimit(row, limits));
    return {
        rows,
        sustained: passing.length === 0 ? null : passing.reduce((best, row) => (row.rps > best.rps ? row : best)),
    };
};

export const levelsFrom = (text) =>
    text.split(',').map((part) => {
        const level = Number(part);
        if (!Number.isSafeInteger(level) || level < 1)
            throw new Error(`connection levels are whole numbers, got "${part}"`);
        return level;
    });

export const childPids = async (pid, read) => {
    const text = await read(`/proc/${String(pid)}/task/${String(pid)}/children`).catch(() => '');
    return text.split(/\s+/).filter(Boolean).map(Number);
};

export const rssMiB = async (pid, read) => {
    const status = await read(`/proc/${String(pid)}/status`).catch(() => '');
    const match = /^VmRSS:\s+(\d+) kB$/m.exec(status);
    return match ? Math.round(Number(match[1]) / 1024) : null;
};

export const MEMORY_SAMPLE_MS = 5000;

export const createRssSampler = (pid, read, now = () => new Date()) => {
    const peaks = {};
    const phasePeaks = {};
    const samples = [];
    let phase = 'starting';
    return {
        phase: (name) => {
            phase = name;
        },
        sample: async () => {
            const workersMiB = {};
            for (const worker of await childPids(pid, read)) {
                const rss = await rssMiB(worker, read);
                if (rss === null) continue;
                workersMiB[worker] = rss;
                peaks[worker] = Math.max(peaks[worker] ?? 0, rss);
                phasePeaks[phase] = Math.max(phasePeaks[phase] ?? 0, rss);
            }
            samples.push({ at: now().toISOString(), phase, primaryMiB: await rssMiB(pid, read), workersMiB });
        },
        peaks: () => ({ ...peaks }),
        phasePeaks: () => ({ ...phasePeaks }),
        samples: () => [...samples],
    };
};

export const createLoadRecord = (base, write) => {
    const record = { ...base, complete: false, stoppedBy: null, mix: { rows: [], sustained: null }, probes: {} };
    let saving = Promise.resolve();
    const save = (change, sampler) => {
        Object.assign(record, change, {
            workerRssMiB: sampler.peaks(),
            phaseRssMiB: sampler.phasePeaks(),
            memory: sampler.samples(),
        });
        const copy = structuredClone(record);
        saving = saving.then(() => write(copy));
        return saving;
    };
    return {
        level: (row, sampler) => save({ mix: { ...record.mix, rows: [...record.mix.rows, row] } }, sampler),
        mix: (mix, sampler) => save({ mix }, sampler),
        probe: (name, row, sampler) => save({ probes: { ...record.probes, [name]: row } }, sampler),
        memory: (sampler) => save({}, sampler),
        finish: (sampler) => save({ complete: true }, sampler),
        stop: (signal, sampler) => save({ stoppedBy: signal }, sampler),
    };
};

export const EXIT_CODES = { SIGINT: 130, SIGTERM: 143 };

export const onStopSignal = (target, stop, context) => {
    for (const signal of Object.keys(EXIT_CODES)) target.once(signal, () => void stop(signal, context));
};

export const stopChild = async (child) => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, 'exit');
    child.kill('SIGTERM');
    await exited;
};

export const stopRun = async (signal, { record, sampler, child, log, exit }) => {
    await record.stop(signal, sampler);
    await stopChild(child);
    log({ event: 'scale.load_stopped', signal });
    exit(EXIT_CODES[signal]);
};

export const apiCommand = (node, args, cpus) => (cpus ? ['taskset', '-c', cpus, node, ...args] : [node, ...args]);
