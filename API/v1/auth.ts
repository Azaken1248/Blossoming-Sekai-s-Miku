import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { readJson } from '../body.ts';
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

const NOT_JSON = problem(
    415,
    'UNSUPPORTED_MEDIA_TYPE',
    'Request body must be JSON',
    'Send it with Content-Type: application/json.',
);

export const requireKey = (req: Request, _res: Response, next: NextFunction): void => {
    const check = checkApiKey(req);
    next(check === 'ok' ? undefined : new ProblemError(REFUSALS[check]));
};

export const requireJson = (req: Request, _res: Response, next: NextFunction): void => {
    const sent = req.get('content-length') !== '0' && req.is('application/json') === false;
    next(sent ? new ProblemError(NOT_JSON) : undefined);
};

export const keyedWrite: RequestHandler[] = [requireKey, requireJson, readJson];
