import '../Config/loadEnv.ts';
import { runCli, runRestore } from '../Utils/Backup/backupJobs.js';

process.exitCode = await runCli((args, log) => runRestore(args, log, process.env), process.argv.slice(2));
