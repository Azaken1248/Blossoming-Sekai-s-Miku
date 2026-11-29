import './Config/loadEnv.ts';
import { startOrExit } from './Config/start.ts';
import { nameService } from './Runtime/logger.ts';

nameService('bot');
startOrExit('bot');
await import('./Discord/bot.ts');
