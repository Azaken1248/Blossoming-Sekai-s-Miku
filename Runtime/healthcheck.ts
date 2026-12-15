import { existsSync } from 'node:fs';
import { describeAddress } from './serverAddress.ts';
import { readVariable } from '../Config/variables.ts';

export const HEALTHCHECK_MS = 4_000;

type Target = 'bot' | 'api';

const addressOf = (target: Target, env: NodeJS.ProcessEnv): string =>
    target === 'bot'
        ? describeAddress('127.0.0.1', readVariable('BOT_HEALTH_PORT', env))
        : describeAddress(readVariable('HOST', env), readVariable('PORT', env));

export const isHealthy = async (
    target: string | undefined,
    env: NodeJS.ProcessEnv,
    request: typeof fetch = fetch,
): Promise<boolean> => {
    if (target !== 'bot' && target !== 'api') throw new TypeError('Usage: healthcheck bot | api');
    const readyFile = target === 'api' ? readVariable('READY_FILE', env) : undefined;
    if (readyFile !== undefined && !existsSync(readyFile)) return false;
    try {
        const { ok } = await request(`${addressOf(target, env)}/health/ready`, {
            signal: AbortSignal.timeout(HEALTHCHECK_MS),
        });
        return ok;
    } catch {
        return false;
    }
};
