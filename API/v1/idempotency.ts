import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import type { TaskSource } from '../../Services/taskSource.ts';
import type { Viewer } from '../../Utils/domain/access.ts';
import { viewerOf } from '../access/viewer.ts';
import { problem, ProblemError } from './problem.ts';

export const IDEMPOTENCY_HEADER = 'Idempotency-Key';
export const REPLAYED_HEADER = 'Idempotent-Replayed';

const VALID_KEY = /^[\x21-\x7E]{1,255}$/;

export const sourceOf = (
    req: Request,
    res: Response,
    body: Readonly<Record<string, unknown>>,
): TaskSource | undefined => {
    const key = req.get(IDEMPOTENCY_HEADER);
    if (key === undefined) return undefined;
    if (!VALID_KEY.test(key)) {
        throw new ProblemError(
            problem(400, 'VALIDATION_FAILED', 'Request not valid', undefined, [
                { path: 'headers.idempotency-key', message: 'Must be 1 to 255 visible ASCII characters' },
            ]),
        );
    }
    const { kind, id } = viewerOf(res) as Extract<Viewer, { readonly id: string }>;
    return {
        id: `api:${kind}:${id}:${key}`,
        hash: createHash('sha256')
            .update(JSON.stringify(body, Object.keys(body).sort()))
            .digest('hex'),
    };
};
