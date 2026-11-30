import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { requireWrite } from '../access/guards.ts';
import { readJson } from '../body.ts';
import { problem, ProblemError } from './problem.ts';

const NOT_JSON = problem(
    415,
    'UNSUPPORTED_MEDIA_TYPE',
    'Request body must be JSON',
    'Send it with Content-Type: application/json.',
);

export const requireJson = (req: Request, _res: Response, next: NextFunction): void => {
    const sent = req.get('content-length') !== '0' && req.is('application/json') === false;
    next(sent ? new ProblemError(NOT_JSON) : undefined);
};

export const keyedWrite: RequestHandler[] = [requireWrite, requireJson, readJson];
