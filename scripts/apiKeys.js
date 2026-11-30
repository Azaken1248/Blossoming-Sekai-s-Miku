import '../Config/loadEnv.ts';
import { startOrExit } from '../Config/start.ts';
import connectDB, { disconnectDB } from '../DB/db.js';
import { runKeyCommand } from '../API/keys/cli.ts';
import { withContext } from '../Runtime/context.ts';
import { nameService } from '../Runtime/logger.ts';
import { apiKeyService } from '../Services/index.ts';

nameService('keys');
startOrExit('keys');
await connectDB();
process.exitCode = await withContext({ cli: 'keys' }, () =>
    runKeyCommand(process.argv.slice(2), apiKeyService, console),
);
await disconnectDB();
