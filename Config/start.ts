import { requireValidConfig, type ProcessKind } from './check.ts';

export const startOrExit = (kind: ProcessKind, env: NodeJS.ProcessEnv = process.env): void => {
    try {
        requireValidConfig(kind, env);
    } catch (error) {
        console.error(`[CONFIG] ❌ ${(error as Error).message}`);
        process.exit(1);
    }
};
