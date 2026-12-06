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

export const summaryOf = (result) => {
    const sent = result.requests.total;
    const failed = result.non2xx + result.errors + result.timeouts;
    return {
        connections: result.connections,
        rps: Math.round(result.requests.average),
        p50: result.latency.p50,
        p90: result.latency.p90,
        p97_5: result.latency.p97_5,
        p99: result.latency.p99,
        failed,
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

export const createRssSampler = (pid, read) => {
    const peaks = {};
    return {
        sample: async () => {
            for (const worker of await childPids(pid, read)) {
                const rss = await rssMiB(worker, read);
                if (rss !== null) peaks[worker] = Math.max(peaks[worker] ?? 0, rss);
            }
        },
        peaks: () => ({ ...peaks }),
    };
};

export const apiCommand = (node, script, cpus) => (cpus ? ['taskset', '-c', cpus, node, script] : [node, script]);
