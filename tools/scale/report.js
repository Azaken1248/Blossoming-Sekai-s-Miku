export const TARGETS = {
    members: 1_000_000,
    tasks: 100_000_000,
    rps: 2000,
    hotP95Ms: 100,
    loadLatencyMs: 250,
    workerRssMiB: 512,
    botHeapMiB: 1024,
    schedulerMs: 10_000,
};

const verdict = (passed) => (passed ? 'met' : '**missed**');
const number = (value) => (value === null || value === undefined ? 'n/a' : value.toLocaleString('en'));
const MIB = 1024 * 1024;

const table = (headers, rows) => [
    `| ${headers.join(' | ')} |`,
    `|${headers.map(() => '---').join('|')}|`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
];

const stepSection = (result) => {
    const { step, sizes, hot, passes, scheduler } = result;
    const slowest = Math.max(...Object.values(hot).map((read) => read.p95 ?? 0));
    const scans = Object.values(hot).filter((read) => read.collectionScan).length;
    const coldOnly = Object.values(hot).some((read) => read.coldP95 === undefined);
    const schedulerMs = Object.values(scheduler).reduce((total, scan) => total + (scan.max ?? 0), 0);
    const stopped = Object.keys(scheduler).filter((name) => scheduler[name].error !== undefined);
    return [
        `### ${step.name}: ${number(step.members)} members, ${number(step.tasks)} tasks`,
        '',
        `Seeded in ${number(Math.round(result.seedMs / 60_000))} min. Data ${number(Math.round(sizes.dataBytes / MIB))} MiB, on disk ${number(Math.round(sizes.storageBytes / MIB))} MiB, indexes ${number(Math.round(sizes.indexBytes / MIB))} MiB. ${number(result.pending)} pending tasks.`,
        '',
        `Hot reads: slowest p95 ${number(slowest)} ms (target under ${String(TARGETS.hotP95Ms)} ms, ${verdict(slowest < TARGETS.hotP95Ms)}); ${String(scans)} read(s) scanned a whole collection.`,
        coldOnly
            ? 'This step was timed before the warm-up pass existed, so its p95 includes reading cold pages from disk.'
            : 'The p95 is from a second pass over the same members; cold p95 is the first pass, as after a restart.',
        stopped.length > 0
            ? `Scheduler: not finished, ${stopped.join(', ')} stopped (${stopped.map((name) => scheduler[name].error).join('; ')}); the finished scans took ${number(schedulerMs)} ms (target under ${number(TARGETS.schedulerMs)} ms, ${verdict(false)}).`
            : `Scheduler: ${number(schedulerMs)} ms for all three scans (target under ${number(TARGETS.schedulerMs)} ms, ${verdict(schedulerMs < TARGETS.schedulerMs)}).`,
        '',
        ...table(
            ['read', 'p50 ms', 'p95 ms', 'max ms', 'cold p95 ms', 'docs examined', 'keys examined', 'collection scan'],
            Object.entries(hot).map(([name, read]) => [
                name,
                number(read.p50),
                number(read.p95),
                number(read.max),
                number(read.coldP95),
                number(read.docsExamined),
                number(read.keysExamined),
                read.collectionScan ? '**yes**' : 'no',
            ]),
        ),
        '',
        ...table(
            ['full pass', 'p50 ms', 'max ms', 'error'],
            Object.entries({ ...passes, ...scheduler }).map(([name, read]) => [
                name,
                number(read.p50),
                number(read.max),
                read.error ?? '',
            ]),
        ),
        '',
    ];
};

const outcomes = (row) => {
    const codes = Object.entries(row.statusCodes ?? {}).map(([code, count]) => `${code}: ${number(count)}`);
    return [...codes, ...(row.timeouts ? [`timed out: ${number(row.timeouts)}`] : [])].join(', ');
};

const partialNote = (load) => {
    if (load.complete !== false) return [];
    const why = load.stoppedBy ? `It was stopped by ${load.stoppedBy}` : 'It ended before finishing';
    const levels = load.mix.rows.length;
    const probes = Object.keys(load.probes).length;
    return [
        `**Partial run.** ${why} after ${String(levels)} load level(s) and ${String(probes)} probe(s); only those are below.`,
        '',
    ];
};

const sampleTotal = ({ primaryMiB, workersMiB }) =>
    (primaryMiB ?? 0) + Object.values(workersMiB).reduce((total, rss) => total + rss, 0);

const memoryNote = ({ memory = [], memorySeconds = 5, phaseRssMiB = {} }) => {
    if (memory.length === 0) return [];
    const peak = Math.max(...memory.map(sampleTotal));
    const phases = Object.entries(phaseRssMiB);
    return [
        `Memory sampled every ${String(memorySeconds)} s and at the end of each phase, ${number(memory.length)} samples: the API's peak total, primary and workers together, was ${number(peak)} MiB.`,
        '',
        ...(phases.length === 0
            ? []
            : [
                  ...table(
                      ['phase', 'peak worker MiB'],
                      phases.map(([phase, rss]) => [phase, number(rss)]),
                  ),
                  '',
              ]),
    ];
};

const loadSection = (load) => {
    if (!load) return ['## API load', '', 'Not run yet.', ''];
    const sustained = load.mix.sustained;
    const rps = sustained?.rps ?? 0;
    const worst = Math.max(0, ...Object.values(load.workerRssMiB));
    return [
        '## API load',
        '',
        ...partialNote(load),
        `${String(load.workers)} workers against ${number(load.members)} members. Highest rate kept under ${String(TARGETS.loadLatencyMs)} ms p97.5 and 1% errors: ${number(rps)} rps (target ${number(TARGETS.rps)}, ${verdict(rps >= TARGETS.rps)}). Peak worker memory ${number(worst)} MiB (target under ${String(TARGETS.workerRssMiB)}, ${verdict(worst < TARGETS.workerRssMiB)}).`,
        '',
        ...(load.allocator ? [`Memory allocator: ${load.allocator}.`, ''] : []),
        ...memoryNote(load),
        ...table(
            ['connections', 'rps', 'p50 ms', 'p90 ms', 'p97.5 ms', 'p99 ms', 'failed', 'answers'],
            load.mix.rows.map((row) => [
                ...[row.connections, row.rps, row.p50, row.p90, row.p97_5, row.p99, row.failed].map(number),
                outcomes(row),
            ]),
        ),
        '',
        ...table(
            ['route', 'rps', 'p50 ms', 'p97.5 ms', 'failed', 'answers'],
            Object.entries(load.probes).map(([name, row]) => [
                name,
                ...[row.rps, row.p50, row.p97_5, row.failed].map(number),
                outcomes(row),
            ]),
        ),
        '',
    ];
};

const botSection = (bot) => {
    if (!bot) return ['## Bot memory', '', 'Not run yet.', ''];
    return [
        '## Bot memory',
        '',
        `Peak heap ${number(bot.peakHeapMiB)} MiB with ${number(bot.membersKept)} members kept (target under ${number(TARGETS.botHeapMiB)} MiB, ${verdict(bot.peakHeapMiB < TARGETS.botHeapMiB)}).`,
        '',
        ...table(
            ['moment', 'heap MiB', 'rss MiB', 'members cached', 'users cached'],
            bot.rows.map((row) => [
                row.label,
                ...[row.heapMiB, row.rssMiB, row.cachedMembers, row.cachedUsers].map(number),
            ]),
        ),
        '',
    ];
};

export const renderReport = ({ results, load, bot }) => {
    const largest = results.at(-1);
    const reached = largest
        ? `The largest step reached ${number(largest.step.members)} members and ${number(largest.step.tasks)} tasks (target ${number(TARGETS.members)} and ${number(TARGETS.tasks)}, ${verdict(largest.step.members >= TARGETS.members && largest.step.tasks >= TARGETS.tasks)}).`
        : 'No step has finished yet.';
    return [
        '# Scale proof',
        '',
        reached,
        '',
        '## Data steps',
        '',
        ...results.flatMap(stepSection),
        ...loadSection(load),
        ...botSection(bot),
    ].join('\n');
};
