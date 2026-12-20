import type { Request, Response } from 'express';
import { isDatabaseConnected } from '../DB/db.js';
import { VERSION } from '../Runtime/version.ts';
import type { StoreState } from './rateStore.ts';

export const live = (_req: Request, res: Response): void => {
    res.set('cache-control', 'no-store').json({ status: 'ok', version: VERSION, uptime: Math.round(process.uptime()) });
};

export const ready =
    (database: () => boolean = isDatabaseConnected, rateLimits: () => StoreState = () => 'memory') =>
    (_req: Request, res: Response): void => {
        const checks = { database: database() };
        const ok = Object.values(checks).every(Boolean);
        res.set('cache-control', 'no-store')
            .status(ok ? 200 : 503)
            .json({ status: ok ? 'ok' : 'unavailable', checks, rateLimits: rateLimits() });
    };
