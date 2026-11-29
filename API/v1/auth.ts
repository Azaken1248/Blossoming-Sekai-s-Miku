import type { NextFunction, Request, Response } from 'express';
import { checkApiKey } from '../middleware/requireApiKey.ts';
import { problem, ProblemError } from './problem.ts';

const REFUSALS = {
    unconfigured: problem(
        503,
        'WRITES_DISABLED',
        'Writes are disabled',
        'The server has no API_KEY configured, so every write is refused.',
    ),
    rejected: problem(401, 'UNAUTHORIZED', 'A valid x-api-key header is required'),
} as const;

export const requireKey = (req: Request, _res: Response, next: NextFunction): void => {
    const check = checkApiKey(req);
    next(check === 'ok' ? undefined : new ProblemError(REFUSALS[check]));
};
