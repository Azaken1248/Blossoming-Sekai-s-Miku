import type { Request, Response } from 'express';
import { logger } from '../../Runtime/logger.ts';
import { reportError } from '../../Runtime/report.ts';

interface Handling {
    readonly label: string;
    readonly failure: string;
    readonly known?: (error: unknown, res: Response) => boolean;
}

export const handle =
    ({ label, failure, known }: Handling, run: (req: Request, res: Response) => Promise<void>) =>
    (req: Request, res: Response): void => {
        run(req, res).catch((error: unknown) => {
            if (known?.(error, res)) return;
            logger.error({ event: 'api.failed', label, err: error });
            reportError(error, { event: 'api.failed', label });
            res.status(500).json({ error: failure });
        });
    };
