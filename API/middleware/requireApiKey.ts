import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const MIN_RECOMMENDED_KEY_LENGTH = 32;

const getApiKey = () => process.env['API_KEY'] || '';

const COMPARE_KEY = crypto.randomBytes(32);

const mac = (secret: string) => crypto.createHmac('sha256', COMPARE_KEY).update(secret, 'utf8').digest();

const secretsMatch = (presented: string, expected: string) => crypto.timingSafeEqual(mac(presented), mac(expected));

const oneLine = (text: string) => text.replace(/[\r\n]+/g, ' ');

const described = (req: Request) => `${oneLine(req.method)} ${oneLine(req.originalUrl)}`;

export const requireApiKey = (req: Request, res: Response, next: NextFunction): void => {
    const expected = getApiKey();
    if (!expected) {
        console.error(`[AUTH] Rejected ${described(req)} - API_KEY is not configured on this server.`);
        res.status(503).json({ error: 'Write operations are disabled: the server has no API_KEY configured.' });
        return;
    }
    const presented = req.get('x-api-key');
    if (!presented || !secretsMatch(presented, expected)) {
        console.warn(`[AUTH] Unauthorized ${described(req)} from ${oneLine(req.ip ?? 'unknown')}`);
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
