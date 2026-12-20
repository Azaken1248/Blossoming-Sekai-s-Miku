import cluster from 'node:cluster';
import { fileURLToPath } from 'node:url';
import { readVariable } from '../Config/variables.ts';
import { WORKER_VARIABLE } from '../Config/workers.ts';
import { createCrashHandler, onCrash } from '../Runtime/crash.ts';
import { logger } from '../Runtime/logger.ts';
import { readySignal } from '../Runtime/ready.ts';
import { flushReports, reportError, startReporting } from '../Runtime/report.ts';
import { createShutdown, onSignals } from '../Runtime/shutdown.ts';
import { VERSION } from '../Runtime/version.ts';
import { createPrimary, onReload, PRIMARY_DEADLINE_MS } from './cluster.ts';

const exit = (code: number) => process.exit(code);

startReporting('api');
onCrash(createCrashHandler({ logger, report: reportError, flush: flushReports, exit }));

cluster.schedulingPolicy = cluster.SCHED_RR;
cluster.setupPrimary({ exec: fileURLToPath(new URL('api.js', import.meta.url)) });

const primary = createPrimary({
    count: readVariable('API_WORKERS'),
    fork: (index) => {
        const worker = cluster.fork({ [WORKER_VARIABLE]: String(index), READY_FILE: '' });
        return {
            on: (event, listener) => worker.on(event, listener),
            kill: (signal) => worker.process.kill(signal),
        };
    },
    logger,
    parent: readySignal(readVariable('READY_FILE')),
    exit,
});

const shutdown = createShutdown({ logger, exit, deadlineMs: PRIMARY_DEADLINE_MS, flush: () => flushReports(2000) });
shutdown.add({ name: 'workers', run: primary.stop });
onSignals(shutdown);
onReload(primary.reload);

logger.info({ event: 'cluster.starting', version: VERSION, workers: readVariable('API_WORKERS') });
await primary.start();
