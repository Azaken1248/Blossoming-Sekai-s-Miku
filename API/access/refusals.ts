import type { Request, Response } from 'express';
import { sendProblem } from '../v1/http.ts';
import { problem, type Problem } from '../v1/problem.ts';

const PROBLEM_PATHS = /^\/(?:api\/v1|auth)(?:[/?]|$)/;

export const REFUSALS = {
    badKey: problem(401, 'UNAUTHORIZED', 'API key not valid', 'The key is unknown, malformed or revoked.'),
    noKey: problem(401, 'UNAUTHORIZED', 'A valid x-api-key header is required'),
    login: problem(401, 'LOGIN_REQUIRED', 'Log in to see this'),
    staffOnly: problem(403, 'STAFF_ONLY', 'Only managers and owners can see this'),
    profilePrivate: problem(403, 'PROFILE_PRIVATE', 'This profile is private'),
    readScope: problem(403, 'SCOPE_MISSING', 'This key does not have the read scope'),
    writeScope: problem(403, 'SCOPE_MISSING', 'This key does not have the write scope'),
    csrf: problem(
        403,
        'CSRF_FAILED',
        'Request not trusted',
        'Send the x-csrf-token from /auth/me, from an allowed origin.',
    ),
    loginDisabled: problem(503, 'LOGIN_DISABLED', 'Login is not set up on this server'),
} as const;

export const refuse = (req: Request, res: Response, answer: Problem): void => {
    if (PROBLEM_PATHS.test(req.originalUrl)) {
        sendProblem(res, answer);
        return;
    }
    res.status(answer.status).json({ error: answer.status === 401 ? 'Unauthorized' : 'Forbidden' });
};
