export const STEPS = [
    { name: '10k', members: 10_000, tasks: 1_000_000 },
    { name: '100k', members: 100_000, tasks: 10_000_000 },
    { name: '1M', members: 1_000_000, tasks: 100_000_000 },
];

const stepOf = (text) => {
    const [members, tasks] = text.split(':').map(Number);
    if (!Number.isSafeInteger(members) || !Number.isSafeInteger(tasks) || members < 1 || tasks < 1) {
        throw new Error(`a step is members:tasks in whole numbers, got "${text}"`);
    }
    return { name: `${String(members)}m-${String(tasks)}t`, members, tasks };
};

export const stepsFrom = (text) => {
    if (!text) return STEPS;
    const steps = text.split(',').map(stepOf);
    for (let index = 1; index < steps.length; index += 1) {
        if (steps[index].members < steps[index - 1].members || steps[index].tasks < steps[index - 1].tasks) {
            throw new Error('steps must not shrink: each one adds to the data of the one before');
        }
    }
    return steps;
};

export const percentile = (sorted, share) =>
    sorted.length === 0 ? null : sorted[Math.min(sorted.length - 1, Math.ceil(share * sorted.length) - 1)];

export const summarise = (samples) => {
    const sorted = [...samples].sort((left, right) => left - right);
    const round = (value) => (value === null ? null : Math.round(value * 10) / 10);
    return {
        runs: sorted.length,
        p50: round(percentile(sorted, 0.5)),
        p95: round(percentile(sorted, 0.95)),
        max: round(sorted.at(-1) ?? null),
    };
};
