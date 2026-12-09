import '../Config/loadEnv.ts';
import { runCli, runCompare } from '../Utils/Backup/backupJobs.js';

process.exitCode = await runCli((args, log) => runCompare(args, log, process.env), process.argv.slice(2));
