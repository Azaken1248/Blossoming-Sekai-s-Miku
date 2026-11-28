import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { MINUTE } from '../Utils/domain/durations.ts';

export const RATE_WINDOW = 5 * MINUTE;

export interface RateLimits {
    readonly reads: number;
    readonly writes: number;
}

const limiter = (limit: number, skip: (method: string) => boolean): RequestHandler =>
    rateLimit({
        windowMs: RATE_WINDOW,
        limit,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        skip: (req) => skip(req.method),
        message: { error: 'Too many requests. Wait a few minutes and try again.' },
    });

export const rateLimiters = ({ reads, writes }: RateLimits): RequestHandler[] => [
    limiter(reads, () => false),
    limiter(writes, (method) => method === 'GET' || method === 'HEAD' || method === 'OPTIONS'),
];
