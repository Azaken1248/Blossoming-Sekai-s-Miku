import '../Config/loadEnv.ts';
import { startOrExit } from '../Config/start.ts';
import { nameService } from '../Runtime/logger.ts';
import { alertDevelopers } from '../Utils/Backup/backupAlerts.js';
import { runCli, runMirror } from '../Utils/Backup/backupJobs.js';

nameService('backup');
startOrExit('backup');
process.exitCode = await runCli(runMirror, process.env, console, {
    onFailure: alertDevelopers('mirror', process.env),
});
