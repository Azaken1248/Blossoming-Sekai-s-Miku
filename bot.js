import './Config/loadEnv.ts';
import { startOrExit } from './Config/start.ts';

startOrExit('bot');
await import('./Discord/bot.ts');
