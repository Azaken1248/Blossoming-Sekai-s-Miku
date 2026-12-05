import { readVariable } from '../Config/variables.ts';
import { isFirstWorker } from '../Config/workers.ts';
import connectDB, { disconnectDB } from '../DB/db.js';
import { createCrashHandler, onCrash } from '../Runtime/crash.ts';
import { close } from '../Runtime/healthServer.ts';
import { logger } from '../Runtime/logger.ts';
import { flushReports, reportError, startReporting } from '../Runtime/report.ts';
import { createShutdown, onSignals } from '../Runtime/shutdown.ts';
import app, { drain, rateStore } from './app.ts';
import { describeCorsPolicy } from './corsPolicy.ts';
import { reportAccess } from './access/report.ts';
import { describeAddress } from './serverAddress.ts';
import { afterListening, listening } from './startup.ts';

const exit = (code: number) => process.exit(code);

startReporting('api');
const shutdown = createShutdown({ logger, exit, flush: () => flushReports(2000) });
onSignals(shutdown);
onCrash(createCrashHandler({ logger, report: reportError, flush: flushReports, exit }));

const PORT = readVariable('PORT');
const HOST = readVariable('HOST');

logger.info({ event: 'startup.begin' });
await connectDB();
rateStore.start();

const server = app.listen(
    PORT,
    HOST,
    listening(() => {
        logger.info({ event: 'startup.ready', address: describeAddress(HOST, PORT), cors: describeCorsPolicy() });
        afterListening(process, isFirstWorker(), reportAccess, (error) => {
            logger.error({ event: 'auth.status_failed', err: error });
        });
    }),
);

shutdown.add({
    name: 'http',
    run: () => {
        drain.start();
        return close(server);
    },
});
shutdown.add({ name: 'rate limits', run: rateStore.close });
shutdown.add({ name: 'database', run: disconnectDB });
