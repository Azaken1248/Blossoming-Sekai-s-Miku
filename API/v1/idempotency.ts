import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import type { TaskSource } from '../../Services/taskSource.ts';
import { viewerOf } from '../access/viewer.ts';
import { problem, ProblemError } from './problem.ts';

export const IDEMPOTENCY_HEADER = 'Idempotency-Key';
export const REPLAYED_HEADER = 'Idempotent-Replayed';

const VALID_KEY = /^[\x21-\x7E]{1,255}$/;

const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value === null || typeof value !== 'object') return value;
    return Object.fromEntries(
        Object.entries(value)
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([key, entry]) => [key, canonical(entry)]),
    );
};

export const sourceOf = (req: Request, res: Response, body: unknown): TaskSource | undefined => {
    const key = req.get(IDEMPOTENCY_HEADER);
    if (key === undefined) return undefined;
    if (!VALID_KEY.test(key)) {
        throw new ProblemError(
            problem(400, 'VALIDATION_FAILED', 'Request not valid', undefined, [
                { path: 'headers.idempotency-key', message: 'Must be 1 to 255 visible ASCII characters' },
            ]),
        );
    }
    const viewer = viewerOf(res);
    const owner = viewer.kind === 'anonymous' ? 'anonymous' : `${viewer.kind}:${viewer.id}`;
    return {
        id: `api:${owner}:${key}`,
        hash: createHash('sha256')
            .update(JSON.stringify(canonical(body)))
            .digest('hex'),
    };
};
