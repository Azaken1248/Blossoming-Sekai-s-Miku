import { constants, enableCompileCache } from 'node:module';
import { fileURLToPath } from 'node:url';
import { logger } from './logger.ts';

export const COMPILE_CACHE_DIRECTORY = fileURLToPath(new URL('../.cache/compile', import.meta.url));

export const useCompileCache = (enable = enableCompileCache, directory = COMPILE_CACHE_DIRECTORY): void => {
    const { status, message } = enable(directory);
    if (status === constants.compileCacheStatus.FAILED)
        logger.warn({ event: 'compile_cache.failed', directory, reason: message });
};
