import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { readVariable } from '../../Config/variables.ts';
import { logger } from '../../Runtime/logger.ts';

const MIN_RECOMMENDED_KEY_LENGTH = 32;

const getApiKey = () => readVariable('API_KEY') ?? '';

const secretsMatch = (presented: string, expected: string) => {
    const given = Buffer.from(presented, 'utf8');
    const wanted = Buffer.from(expected, 'utf8');
    return given.length === wanted.length && crypto.timingSafeEqual(given, wanted);
};

export type KeyCheck = 'ok' | 'unconfigured' | 'rejected';

export const checkApiKey = (req: Request): KeyCheck => {
    const method = req.method.replace(/\n|\r/g, '');
    const path = req.originalUrl.split('?', 1).join('').replace(/\n|\r/g, '');
    const expected = getApiKey();
    if (!expected) {
        logger.error({ event: 'auth.unconfigured', method, path });
        return 'unconfigured';
    }
    const presented = req.get('x-api-key');
    if (!presented || !secretsMatch(presented, expected)) {
        const ip = (req.ip ?? 'unknown').replace(/\n|\r/g, '');
        logger.warn({ event: 'auth.rejected', reason: presented ? 'wrong_key' : 'no_key', method, path, ip });
        return 'rejected';
    }
    return 'ok';
};

export const requireApiKey = (req: Request, res: Response, next: NextFunction): void => {
    const check = checkApiKey(req);
    if (check === 'unconfigured') {
        res.status(503).json({ error: 'Write operations are disabled: the server has no API_KEY configured.' });
    } else if (check === 'rejected') {
        res.status(401).json({ error: 'Unauthorized' });
    } else {
        next();
    }
};

export const reportApiKeyStatus = (): void => {
    const key = getApiKey();
    if (!key) {
        logger.warn(
            { event: 'auth.key_missing' },
            'API_KEY is not set: reads work, every write returns 503. Generate one with: openssl rand -hex 32',
        );
        return;
    }
    if (key.length < MIN_RECOMMENDED_KEY_LENGTH) {
        logger.warn({ event: 'auth.key_short', minimum: MIN_RECOMMENDED_KEY_LENGTH });
        return;
    }
    logger.info({ event: 'auth.key_configured' });
};
