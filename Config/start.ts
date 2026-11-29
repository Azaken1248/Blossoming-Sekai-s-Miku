import { logger } from '../Runtime/logger.ts';
import { ConfigInvalidError, findConfigProblems, type ProcessKind } from './check.ts';

export const startOrExit = (kind: ProcessKind, env: NodeJS.ProcessEnv = process.env): void => {
    const problems = findConfigProblems(kind, env);
    if (problems.length === 0) return;
    logger.fatal({ event: 'config.invalid', problems }, new ConfigInvalidError(kind, problems).message);
    process.exit(1);
};
