import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { readVariable } from '../../Config/variables.ts';

const MIN_RECOMMENDED_KEY_LENGTH = 32;

const getApiKey = () => readVariable('API_KEY') ?? '';

const secretsMatch = (presented: string, expected: string) => {
    const given = Buffer.from(presented, 'utf8');
    const wanted = Buffer.from(expected, 'utf8');
    return given.length === wanted.length && crypto.timingSafeEqual(given, wanted);
};

export const requireApiKey = (req: Request, res: Response, next: NextFunction): void => {
    const method = req.method.replace(/\n|\r/g, '');
    const url = req.originalUrl.replace(/\n|\r/g, '');
    const expected = getApiKey();
    if (!expected) {
        console.error(`[AUTH] Rejected ${method} ${url} - API_KEY is not configured on this server.`);
        res.status(503).json({ error: 'Write operations are disabled: the server has no API_KEY configured.' });
        return;
    }
    const presented = req.get('x-api-key');
    if (!presented || !secretsMatch(presented, expected)) {
        const from = (req.ip ?? 'unknown').replace(/\n|\r/g, '');
        console.warn(`[AUTH] Unauthorized ${method} ${url} from ${from}`);
        res.status(401).json({ error: 'Unauthorized' });
        return;
    }
    next();
};

const warnMissingKey = () => {
    console.warn('');
    console.warn('  ⚠️  API_KEY is not set.');
    console.warn('     Read endpoints work normally. Every write endpoint will return 503.');
    console.warn('     Generate one with:');
    console.warn("       node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"");
    console.warn('     then add API_KEY=<value> to your .env and restart.');
    console.warn('');
};

export const reportApiKeyStatus = (): void => {
    const key = getApiKey();
    if (!key) {
        warnMissingKey();
        return;
    }
    if (key.length < MIN_RECOMMENDED_KEY_LENGTH) {
        console.warn(
            `[AUTH] ⚠️  API_KEY is shorter than the recommended ${String(MIN_RECOMMENDED_KEY_LENGTH)} characters.`,
        );
        return;
    }
    console.log('[AUTH] ✅ API_KEY configured; write endpoints are protected.');
};
