import type { Request, Response } from 'express';
import { isDatabaseConnected } from '../DB/db.js';

export const live = (_req: Request, res: Response): void => {
    res.set('cache-control', 'no-store').json({ status: 'ok', uptime: Math.round(process.uptime()) });
};

export const ready =
    (database: () => boolean = isDatabaseConnected) =>
    (_req: Request, res: Response): void => {
        const checks = { database: database() };
        const ok = Object.values(checks).every(Boolean);
        res.set('cache-control', 'no-store')
            .status(ok ? 200 : 503)
            .json({ status: ok ? 'ok' : 'unavailable', checks });
    };
