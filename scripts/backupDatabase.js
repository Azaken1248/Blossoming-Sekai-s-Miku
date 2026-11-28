import '../Config/loadEnv.ts';
import { startOrExit } from '../Config/start.ts';
import { runBackup, runCli } from '../Utils/Backup/backupJobs.js';

startOrExit('backup');
process.exitCode = await runCli(runBackup, process.env);
