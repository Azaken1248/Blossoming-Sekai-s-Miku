import '../Config/loadEnv.ts';
import { startOrExit } from '../Config/start.ts';
import { nameService } from '../Runtime/logger.ts';
import { runStagingCli } from '../Staging/cli.ts';

nameService('staging');
startOrExit('bot');
process.exitCode = await runStagingCli(process.argv.slice(2), process.env, {
    print: (line) => console.log(line),
    error: (line) => console.error(line),
});
