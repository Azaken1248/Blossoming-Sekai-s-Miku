import '../Config/loadEnv.ts';
import { startOrExit } from '../Config/start.ts';
import { nameService } from '../Runtime/logger.ts';
import { alertDevelopers } from '../Utils/Backup/backupAlerts.js';
import { runBackup, runCli } from '../Utils/Backup/backupJobs.js';

nameService('backup');
startOrExit('backup');
process.exitCode = await runCli(runBackup, process.env, console, {
    onFailure: alertDevelopers('backup', process.env),
});
