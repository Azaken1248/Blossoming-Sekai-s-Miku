import { TARGETS } from './report.js';
import { LIMITS } from './load.js';

export const MARGIN = 2;

export const GATE = {
    hotP95Ms: TARGETS.hotP95Ms * MARGIN,
    schedulerMs: TARGETS.schedulerMs * MARGIN,
    routeP97_5Ms: LIMITS.latencyMs * MARGIN,
    errorShare: LIMITS.errorShare,
    workerRssMiB: TARGETS.workerRssMiB,
    botHeapMiB: TARGETS.botHeapMiB,
};

export const CAPACITY_PROBES = new Set(['card cold']);

const check = (name, ok, detail) => ({ name, ok, detail });
const ms = (value) => `${String(Math.round(value))} ms`;
const p95Of = (read) => read.p95 ?? 0;

const stepChecks = ({ step, hot, passes, scheduler }) => {
    const reads = Object.entries(hot);
    const scanned = reads.filter(([, read]) => read.collectionScan).map(([name]) => name);
    const failedReads = reads.filter(([, read]) => read.error !== undefined).map(([name]) => name);
    const [slowName, slowRead] = reads.reduce((worst, entry) => (p95Of(entry[1]) > p95Of(worst[1]) ? entry : worst));
    const failedPasses = Object.entries({ ...passes, ...scheduler }).filter(([, read]) => read.error !== undefined);
    const schedulerMs = Object.values(scheduler).reduce((total, scan) => total + (scan.max ?? 0), 0);
    const at = `${step.name}:`;
    return [
        check(
            `${at} no read scans a collection`,
            scanned.length === 0,
            scanned.join(', ') || `${String(reads.length)} reads`,
        ),
        check(`${at} every hot read finished`, failedReads.length === 0, failedReads.join(', ') || 'all finished'),
        check(
            `${at} slowest hot read p95 under ${ms(GATE.hotP95Ms)}`,
            p95Of(slowRead) < GATE.hotP95Ms,
            `${slowName} ${ms(p95Of(slowRead))}`,
        ),
        check(
            `${at} every full pass and scheduler scan finished`,
            failedPasses.length === 0,
            failedPasses.map(([name, read]) => `${name}: ${String(read.error)}`).join('; ') || 'all finished',
        ),
        check(`${at} scheduler scans under ${ms(GATE.schedulerMs)}`, schedulerMs < GATE.schedulerMs, ms(schedulerMs)),
    ];
};

const loadChecks = (load) => {
    if (!load) return [check('API load ran', false, 'no load.json')];
    const probes = Object.entries(load.probes);
    const slow = probes.filter(([name, row]) => !CAPACITY_PROBES.has(name) && row.p97_5 >= GATE.routeP97_5Ms);
    const failing = probes.filter(([, row]) => row.errorShare > GATE.errorShare);
    const phases = Object.entries(load.phaseRssMiB ?? {}).filter(([phase]) => !CAPACITY_PROBES.has(phase));
    const sampled = load.phaseRssMiB ? phases.map(([, rss]) => rss) : Object.values(load.workerRssMiB);
    const worst = Math.max(0, ...sampled);
    const during = phases.find(([, rss]) => rss === worst)?.[0];
    return [
        check(
            'API load finished',
            load.complete !== false && probes.length > 0,
            `${String(probes.length)} route probes`,
        ),
        check(
            `every route p97.5 under ${ms(GATE.routeP97_5Ms)}`,
            slow.length === 0,
            slow.map(([name, row]) => `${name} ${ms(row.p97_5)}`).join(', ') || 'all under',
        ),
        check(
            `every route under ${String(GATE.errorShare * 100)}% failed answers`,
            failing.length === 0,
            failing.map(([name, row]) => `${name} ${(row.errorShare * 100).toFixed(1)}%`).join(', ') || 'all under',
        ),
        check(
            `API worker memory under ${String(GATE.workerRssMiB)} MiB, outside capacity probes`,
            sampled.length > 0 && worst < GATE.workerRssMiB,
            sampled.length === 0 ? 'not sampled' : `${String(worst)} MiB${during ? ` during ${during}` : ''}`,
        ),
    ];
};

const botChecks = (bot) =>
    bot
        ? [
              check(
                  `bot heap under ${String(GATE.botHeapMiB)} MiB`,
                  bot.peakHeapMiB < GATE.botHeapMiB,
                  `${String(bot.peakHeapMiB)} MiB`,
              ),
          ]
        : [check('bot memory ran', false, 'no bot.json')];

export const gateChecks = ({ results, load, bot }) => [
    ...(results.length > 0 ? results.flatMap(stepChecks) : [check('a data step finished', false, 'no results')]),
    ...loadChecks(load),
    ...botChecks(bot),
];

const reportOnly = (load) => {
    if (!load) return ['Throughput, report only: the API load did not run.'];
    const rps = load.mix.sustained?.rps;
    return [
        rps === undefined
            ? `Mixed load, report only: no level stayed under ${ms(LIMITS.latencyMs)} p97.5.`
            : `Mixed load, report only: ${rps.toLocaleString('en')} rps kept under ${ms(LIMITS.latencyMs)} p97.5.`,
        ...[...CAPACITY_PROBES]
            .filter((name) => load.probes[name])
            .map(
                (name) =>
                    `${name}, report only: ${String(load.probes[name].rps)} a second, p97.5 ${ms(load.probes[name].p97_5)}${load.phaseRssMiB?.[name] === undefined ? '' : `, worker memory ${String(load.phaseRssMiB[name])} MiB`}.`,
            ),
        ...(load.allocator ? [`API memory allocator: ${load.allocator}.`] : []),
    ];
};

export const renderGate = (checks, load) =>
    [
        '## Weekly load test',
        '',
        `${checks.every((item) => item.ok) ? 'Passed' : '**Failed**'}: ${String(checks.filter((item) => item.ok).length)} of ${String(checks.length)} checks.`,
        '',
        '| check | result | measured |',
        '|---|---|---|',
        ...checks.map((item) => `| ${item.name} | ${item.ok ? 'pass' : '**fail**'} | ${item.detail} |`),
        '',
        ...reportOnly(load).flatMap((line) => [line, '']),
    ].join('\n');
