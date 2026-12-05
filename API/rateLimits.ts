import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { MINUTE } from '../Utils/domain/durations.ts';
import { memoryRateStore, type RateStore } from './rateStore.ts';
import { sendProblem } from './v1/http.ts';
import { problem } from './v1/problem.ts';

export const RATE_WINDOW = 5 * MINUTE;

const V1_PATH = /^\/api\/v1(?:[/?]|$)/;
const TOO_MANY = problem(
    429,
    'RATE_LIMITED',
    'Too many requests',
    'Wait for the seconds in Retry-After, then try again.',
);
const OLD_ANSWER = { error: 'Too many requests. Wait a few minutes and try again.' };

export interface RateLimits {
    readonly reads: number;
    readonly writes: number;
}

const limiter = (name: string, limit: number, skip: (method: string) => boolean, shared: RateStore): RequestHandler => {
    const store = shared.store(name);
    return rateLimit({
        windowMs: RATE_WINDOW,
        limit,
        ...(store ? { store, passOnStoreError: true } : {}),
        ...(shared.logger ? { logger: shared.logger } : {}),
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        skip: (req) => skip(req.method),
        handler: (req, res) => {
            if (V1_PATH.test(req.originalUrl)) sendProblem(res, TOO_MANY);
            else res.status(429).json(OLD_ANSWER);
        },
    });
};

export const rateLimiters = ({ reads, writes }: RateLimits, shared: RateStore = memoryRateStore): RequestHandler[] => [
    limiter('reads', reads, () => false, shared),
    limiter('writes', writes, (method) => method === 'GET' || method === 'HEAD' || method === 'OPTIONS', shared),
];
