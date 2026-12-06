const STALL_MS = 2 * 60_000;
const GIB = 1024 ** 3;

const duration = (seconds) => {
    const minutes = Math.round(seconds / 60);
    return minutes < 120 ? `${String(minutes)} min` : `${(minutes / 60).toFixed(1)} h`;
};

const progressLine = ({ done, target, perSecond, etaSeconds }) => {
    if (done === undefined) return null;
    const share = ((done / target) * 100).toFixed(1);
    const eta = etaSeconds === null ? 'measuring rate' : `${duration(etaSeconds)} left`;
    return `progress   ${done.toLocaleString('en')} / ${target.toLocaleString('en')} (${share}%), ${String(perSecond)}/s, ${eta}`;
};

export const health = (state, now, alive) => {
    if (state.phase === 'done') return 'finished';
    if (!alive) return 'STOPPED: the run is not alive; start it again and it resumes where it left off';
    if (now - Date.parse(state.updatedAt) > STALL_MS) return 'STALLED: no progress written for over 2 minutes';
    return 'running';
};

export const describeStatus = ({ state, results, now, alive, freeBytes, container }) => {
    if (!state) return ['No run has written state here yet.'];
    const lines = [
        `state      ${health(state, now, alive)}`,
        `step       ${state.step}`,
        `phase      ${state.phase}${state.read ? ` (${state.read})` : ''}`,
        progressLine(state),
        `updated    ${state.updatedAt}, started ${state.startedAt}, pid ${String(state.pid)}`,
        `steps done ${results.length === 0 ? 'none yet' : results.map(({ step }) => step.name).join(', ')}`,
        freeBytes === null ? null : `disk free  ${(freeBytes / GIB).toFixed(1)} GiB`,
        container === null ? null : `mongo      ${container}`,
    ];
    return lines.filter((line) => line !== null);
};

export const containerStats = (run, name) =>
    run('docker', [
        'stats',
        '--no-stream',
        '--format',
        'cpu {{.CPUPerc}}, memory {{.MemUsage}}, disk io {{.BlockIO}}',
        name,
    ])
        .then(({ stdout }) => stdout.trim())
        .catch(() => null);
