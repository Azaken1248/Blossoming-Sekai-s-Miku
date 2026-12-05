import { Server } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import type { RequestHandler } from 'express';

export const DRAIN_GRACE_MS = 1_000;

export interface Drainable {
    readonly listening: boolean;
    readonly closeIdleConnections: () => void;
}

export interface Drain {
    readonly middleware: RequestHandler;
    readonly stop: (server: Drainable, graceMs?: number) => Promise<void>;
}

const stopListening = (server: Drainable): Promise<void> =>
    new Promise((resolve, reject) => {
        Server.prototype.close.call(server as unknown as Server, (error) => {
            if (error) reject(error);
            else resolve();
        });
    });

export const createDrain = (): Drain => {
    let draining = false;
    return {
        middleware: (_req, res, next) => {
            if (draining) res.set('Connection', 'close');
            next();
        },
        stop: async (server, graceMs = DRAIN_GRACE_MS) => {
            draining = true;
            if (!server.listening) return;
            await Promise.all([
                stopListening(server),
                delay(graceMs).then(() => {
                    server.closeIdleConnections();
                }),
            ]);
        },
    };
};
