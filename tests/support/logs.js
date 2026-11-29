import { logSink } from '../../Runtime/logger.ts';

const original = logSink.write;

export const captureLogs = (t) => {
    const lines = [];
    logSink.write = (line) => {
        lines.push(JSON.parse(line));
    };
    if (t)
        t.after(() => {
            logSink.write = original;
        });
    return {
        lines,
        failures: () => lines.filter((line) => line.level === 'error').map((line) => [line.label, line.err?.message]),
        events: () => lines.map((line) => line.event),
        errors: () =>
            lines
                .filter((line) => line.level === 'error' || line.level === 'fatal')
                .map((line) => (line.err ? [line.event, `${line.err.type}: ${line.err.message}`] : [line.event])),
        clear: () => {
            lines.length = 0;
        },
        restore: () => {
            logSink.write = original;
        },
    };
};
