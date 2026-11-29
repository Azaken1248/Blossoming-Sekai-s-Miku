import '../Config/loadEnv.ts';
import { startOrExit } from '../Config/start.ts';
import { nameService } from '../Runtime/logger.ts';

nameService('api');
startOrExit('api');
await import('./server.ts');
