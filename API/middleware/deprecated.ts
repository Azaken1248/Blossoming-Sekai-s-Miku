import type { NextFunction, Request, Response } from 'express';
import { logger } from '../../Runtime/logger.ts';

export const DEPRECATED_AT = new Date(Date.UTC(2026, 10, 30));
export const SUNSET_AT = new Date(Date.UTC(2026, 11, 30));

export const successorOf = (originalUrl: string): string => {
    const path = originalUrl.split('?', 1).join('');
    const share = /^\/api\/users\/share\/([^/]+)$/.exec(path);
    if (share) return `/api/v1/users/${String(share[1])}/share`;
    return path.replace(/^\/api\//, '/api/v1/');
};

export const deprecated = (req: Request, res: Response, next: NextFunction): void => {
    const successor = successorOf(req.originalUrl);
    res.setHeader('Deprecation', `@${String(Math.floor(DEPRECATED_AT.getTime() / 1000))}`);
    res.setHeader('Sunset', SUNSET_AT.toUTCString());
    res.setHeader('Link', `<${successor}>; rel="successor-version"`);
    logger.info({ event: 'http.deprecated', method: req.method, successor });
    next();
};
