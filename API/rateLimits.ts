import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { MINUTE } from '../Utils/domain/durations.ts';

export const RATE_WINDOW = 5 * MINUTE;
export const DEFAULT_READS = 300;
export const DEFAULT_WRITES = 30;

export interface RateLimits {
    readonly reads: number;
    readonly writes: number;
}

const positiveWhole = (raw: string | undefined, fallback: number, name: string): number => {
    if (raw === undefined || raw.trim() === '') return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 1)
        throw new RangeError(`${name} must be a whole number above 0, got "${raw}"`);
    return value;
};

export const readRateLimits = (env: NodeJS.ProcessEnv = process.env): RateLimits => ({
    reads: positiveWhole(env['RATE_LIMIT_READS'], DEFAULT_READS, 'RATE_LIMIT_READS'),
    writes: positiveWhole(env['RATE_LIMIT_WRITES'], DEFAULT_WRITES, 'RATE_LIMIT_WRITES'),
});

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
