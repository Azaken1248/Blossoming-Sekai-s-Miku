import '../Config/loadEnv.ts';
import { startOrExit } from '../Config/start.ts';
import { nameService } from '../Runtime/logger.ts';
import { runMigrateCli } from '../Utils/Migrations/main.ts';

nameService('migrate');
startOrExit('migrate');
process.exitCode = await runMigrateCli(process.argv.slice(2), process.env, {
    print: (line) => console.log(line),
    error: (line) => console.error(line),
});
