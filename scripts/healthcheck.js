import '../Config/loadEnv.ts';
import { isHealthy } from '../Runtime/healthcheck.ts';

process.exitCode = (await isHealthy(process.argv[2], process.env)) ? 0 : 1;
