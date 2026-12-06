import type { RequestHandler } from 'express';

export const NO_STORE = 'no-store';
export const PERSONAL_CACHE = 'private, no-store';
export const SHARED_CACHE = 'public, max-age=60, s-maxage=300, stale-while-revalidate=60';
export const LANDING_CACHE = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=60';

export const noStoreByDefault: RequestHandler = (_req, res, next) => {
    res.setHeader('Cache-Control', NO_STORE);
    next();
};
