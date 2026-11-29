import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { withContext } from '../../Runtime/context.ts';
import { logger } from '../../Runtime/logger.ts';

const CF_RAY = /^[0-9a-f]{16}-[A-Z]{3}$/;

export const requestIdOf = (req: Request): string => {
    const ray = req.get('cf-ray');
    return ray !== undefined && CF_RAY.test(ray) ? ray : randomUUID();
};

const routeOf = (req: Request): string => {
    const route = (req.route as { path?: unknown } | undefined)?.path;
    return typeof route === 'string' ? `${req.baseUrl}${route}` : 'unmatched';
};

export const requestLog = (req: Request, res: Response, next: NextFunction): void => {
    const requestId = requestIdOf(req);
    const startedAt = performance.now();
    res.setHeader('X-Request-Id', requestId);
    res.on('finish', () => {
        logger.info({
            event: 'http.request',
            requestId,
            method: req.method,
            route: routeOf(req),
            status: res.statusCode,
            ms: Math.round(performance.now() - startedAt),
        });
    });
    withContext({ requestId }, next);
};
