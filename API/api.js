import cluster from 'node:cluster';
import '../Config/loadEnv.ts';
import { startOrExit } from '../Config/start.ts';
import { readVariable } from '../Config/variables.ts';
import { nameService } from '../Runtime/logger.ts';

nameService('api');
startOrExit('api');
await import(cluster.isPrimary && readVariable('API_WORKERS') > 1 ? './primary.ts' : './server.ts');
