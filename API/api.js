import '../Config/loadEnv.ts';
import { startOrExit } from '../Config/start.ts';

startOrExit('api');
await import('./server.ts');
