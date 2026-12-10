import './Config/loadEnv.ts';
import { startOrExit } from './Config/start.ts';
import { useCompileCache } from './Runtime/compileCache.ts';
import { nameService } from './Runtime/logger.ts';

nameService('bot');
startOrExit('bot');
useCompileCache();
await import('./Discord/bot.ts');
