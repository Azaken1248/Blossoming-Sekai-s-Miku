import { readVariable } from '../Config/variables.ts';
import { logger } from '../Runtime/logger.ts';
import { rateStoreFor } from './rateStore.ts';

export const rateStore = rateStoreFor(readVariable('REDIS_URL'), logger);
