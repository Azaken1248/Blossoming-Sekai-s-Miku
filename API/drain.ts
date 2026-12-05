import type { RequestHandler } from 'express';

export interface Drain {
    readonly start: () => void;
    readonly middleware: RequestHandler;
}

export const createDrain = (): Drain => {
    let draining = false;
    return {
        start: () => {
            draining = true;
        },
        middleware: (_req, res, next) => {
            if (draining) res.set('Connection', 'close');
            next();
        },
    };
};
