import { setTimeout as delay } from 'node:timers/promises';
import type { Logger } from './logger.ts';

export const SHUTDOWN_DEADLINE_MS = 10_000;

export interface ShutdownStep {
    readonly name: string;
    readonly run: () => Promise<unknown>;
}

interface Dependencies {
    readonly logger: Logger;
    readonly exit: (code: number) => void;
    readonly deadlineMs?: number;
    readonly flush?: () => Promise<void>;
}

export interface Shutdown {
    add(step: ShutdownStep): void;
    readonly stopping: () => boolean;
    run(reason: string): Promise<void>;
}

const withDeadline = async (work: Promise<void>, ms: number): Promise<'done' | 'late'> => {
    const deadline = new AbortController();
    try {
        return await Promise.race([
            work.then(() => 'done' as const),
            delay(ms, 'late' as const, { signal: deadline.signal }),
        ]);
    } finally {
        deadline.abort();
    }
};

export const createShutdown = ({
    logger,
    exit,
    deadlineMs = SHUTDOWN_DEADLINE_MS,
    flush = () => Promise.resolve(),
}: Dependencies): Shutdown => {
    const steps: ShutdownStep[] = [];
    let started = false;
    let failed = false;

    const runSteps = async () => {
        for (const step of steps) {
            try {
                await step.run();
                logger.info({ event: 'shutdown.step', step: step.name });
            } catch (err) {
                failed = true;
                logger.error({ event: 'shutdown.step_failed', step: step.name, err });
            }
        }
    };

    return {
        add(step) {
            steps.push(step);
        },
        stopping: () => started,
        async run(reason) {
            if (started) {
                logger.warn({ event: 'shutdown.forced', reason });
                exit(1);
                return;
            }
            started = true;
            const startedAt = Date.now();
            logger.info({ event: 'shutdown.started', reason });
            const outcome = await withDeadline(runSteps(), deadlineMs);
            const ms = Date.now() - startedAt;
            if (outcome === 'late') logger.error({ event: 'shutdown.timed_out', ms, deadlineMs });
            else logger.info({ event: 'shutdown.done', ms, failed });
            await flush().catch(() => undefined);
            exit(outcome === 'done' && !failed ? 0 : 1);
        },
    };
};

export const onSignals = (shutdown: Shutdown, target: Pick<NodeJS.Process, 'on'> = process): void => {
    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
        target.on(signal, () => {
            void shutdown.run(signal);
        });
    }
};
