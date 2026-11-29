import type { Logger } from './logger.ts';

export const CRASH_FLUSH_MS = 2000;

interface Dependencies {
    readonly logger: Logger;
    readonly report: (error: unknown, context: { readonly event: string; readonly kind: string }) => void;
    readonly flush: (timeoutMs: number) => Promise<void>;
    readonly exit: (code: number) => void;
}

type CrashKind = 'uncaughtException' | 'unhandledRejection';

export const createCrashHandler =
    ({ logger, report, flush, exit }: Dependencies) =>
    async (kind: CrashKind, err: unknown): Promise<void> => {
        logger.fatal({ event: 'process.crashed', kind, err });
        report(err, { event: 'process.crashed', kind });
        await flush(CRASH_FLUSH_MS).catch(() => undefined);
        exit(1);
    };

export const onCrash = (
    handle: (kind: CrashKind, err: unknown) => Promise<void>,
    target: Pick<NodeJS.Process, 'on'> = process,
): void => {
    target.on('uncaughtException', (err) => {
        void handle('uncaughtException', err);
    });
    target.on('unhandledRejection', (reason) => {
        void handle('unhandledRejection', reason);
    });
};
