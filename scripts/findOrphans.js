import '../Config/loadEnv.ts';
import { startOrExit } from '../Config/start.ts';
import { nameService } from '../Runtime/logger.ts';
import { runOrphansCli } from '../Utils/Migrations/orphans.ts';

nameService('db-orphans');
startOrExit('migrate');
process.exitCode = await runOrphansCli(process.argv.slice(2), {
    print: (line) => console.log(line),
    error: (line) => console.error(line),
});
