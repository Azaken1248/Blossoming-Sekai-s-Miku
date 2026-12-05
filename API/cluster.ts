import { SHUTDOWN_DEADLINE_MS } from '../Runtime/shutdown.ts';
import type { Parent } from './startup.ts';

export const READY_MS = 30_000;
export const RESPAWN_MS = 1_000;
export const RESPAWN_MAX_MS = 30_000;
export const PRIMARY_DEADLINE_MS = SHUTDOWN_DEADLINE_MS + 3_000;
export const RELOAD_SIGNAL = 'SIGHUP';

export interface WorkerPort {
    readonly on: (event: 'message' | 'exit', listener: (first?: unknown, second?: unknown) => void) => unknown;
    readonly kill: (signal: NodeJS.Signals) => unknown;
}

interface PrimaryLog {
    readonly info: (fields: object) => void;
    readonly warn: (fields: object) => void;
    readonly error: (fields: object) => void;
}

interface Dependencies {
    readonly count: number;
    readonly fork: (index: number) => WorkerPort;
    readonly logger: PrimaryLog;
    readonly parent: Parent;
    readonly exit: (code: number) => void;
    readonly readyMs?: number;
    readonly respawnMs?: number;
}

export interface Primary {
    readonly start: () => Promise<void>;
    readonly reload: () => Promise<void>;
    readonly stop: () => Promise<void>;
}

interface Slot {
    current: WorkerPort | undefined;
    filling: boolean;
    failures: number;
}

export const respawnDelay = (failures: number, base = RESPAWN_MS): number =>
    Math.min(base * 2 ** (failures - 1), RESPAWN_MAX_MS);

class WorkerPool implements Primary {
    readonly #deps: Required<Dependencies>;
    readonly #slots: Slot[];
    readonly #exits = new Map<WorkerPort, Promise<void>>();
    readonly #timers = new Set<NodeJS.Timeout>();
    #stopping = false;
    #reloading = false;

    constructor(deps: Required<Dependencies>) {
        this.#deps = deps;
        this.#slots = Array.from({ length: deps.count }, () => ({ current: undefined, filling: false, failures: 0 }));
    }

    readonly start = async (): Promise<void> => {
        const started = await Promise.all(this.#slots.map((_slot, index) => this.#fill(index)));
        const failed = started.indexOf(false);
        if (failed !== -1) {
            this.#deps.logger.error({ event: 'cluster.start_failed', worker: failed });
            await this.stop();
            this.#deps.exit(1);
            return;
        }
        this.#deps.logger.info({ event: 'cluster.ready', workers: this.#deps.count });
        this.#deps.parent.send?.('ready');
    };

    readonly reload = async (): Promise<void> => {
        const { logger, count } = this.#deps;
        if (this.#stopping || this.#reloading) {
            logger.warn({ event: 'cluster.reload_skipped', reason: this.#stopping ? 'stopping' : 'reloading' });
            return;
        }
        this.#reloading = true;
        logger.info({ event: 'cluster.reload_started', workers: count });
        const failed = await this.#replaceEach();
        this.#reloading = false;
        if (failed === undefined) logger.info({ event: 'cluster.reloaded', workers: count });
        else logger.error({ event: 'cluster.reload_failed', worker: failed });
    };

    readonly stop = async (): Promise<void> => {
        this.#stopping = true;
        for (const timer of this.#timers) clearTimeout(timer);
        this.#timers.clear();
        const running = [...this.#exits];
        for (const [worker] of running) worker.kill('SIGTERM');
        await Promise.all(running.map(([, exited]) => exited));
    };

    async #replaceEach(): Promise<number | undefined> {
        for (const [index, slot] of this.#slots.entries()) {
            if (slot.filling) continue;
            const old = slot.current;
            if (!(await this.#fill(index))) {
                if (slot.current === undefined) this.#respawn(index);
                return index;
            }
            if (old !== undefined) {
                old.kill('SIGTERM');
                await this.#exits.get(old);
            }
        }
        return undefined;
    }

    #spawn(index: number): WorkerPort {
        const worker = this.#deps.fork(index);
        const exited = new Promise<void>((resolve) => {
            worker.on('exit', (code, signal) => {
                this.#exits.delete(worker);
                resolve();
                this.#exited(index, worker, code, signal);
            });
        });
        this.#exits.set(worker, exited);
        return worker;
    }

    #exited(index: number, worker: WorkerPort, code: unknown, signal: unknown): void {
        const slot = this.#slots[index] as Slot;
        if (worker !== slot.current || this.#stopping) return;
        slot.current = undefined;
        this.#deps.logger.error({ event: 'cluster.worker_exited', worker: index, code, signal });
        if (!slot.filling) this.#respawn(index);
    }

    #ready(worker: WorkerPort): Promise<boolean> {
        return new Promise((resolve) => {
            const timer = setTimeout(() => {
                resolve(false);
            }, this.#deps.readyMs);
            const settle = (outcome: boolean) => {
                clearTimeout(timer);
                resolve(outcome);
            };
            worker.on('message', (message) => {
                if (message === 'ready') settle(true);
            });
            worker.on('exit', () => {
                settle(false);
            });
        });
    }

    async #fill(index: number): Promise<boolean> {
        const slot = this.#slots[index] as Slot;
        slot.filling = true;
        const candidate = this.#spawn(index);
        const started = await this.#ready(candidate);
        slot.filling = false;
        if (!started) {
            candidate.kill('SIGTERM');
            return false;
        }
        slot.current = candidate;
        return true;
    }

    #respawn(index: number): void {
        if (this.#stopping) return;
        const slot = this.#slots[index] as Slot;
        slot.failures += 1;
        const timer = setTimeout(
            () => {
                this.#timers.delete(timer);
                if (slot.current !== undefined || slot.filling) return;
                void this.#fill(index).then((started) => {
                    if (!started) {
                        this.#respawn(index);
                        return;
                    }
                    slot.failures = 0;
                    this.#deps.logger.info({ event: 'cluster.worker_restarted', worker: index });
                });
            },
            respawnDelay(slot.failures, this.#deps.respawnMs),
        );
        this.#timers.add(timer);
    }
}

export const createPrimary = ({ readyMs = READY_MS, respawnMs = RESPAWN_MS, ...deps }: Dependencies): Primary =>
    new WorkerPool({ ...deps, readyMs, respawnMs });

export const onReload = (reload: () => Promise<void>, target: Pick<NodeJS.Process, 'on'> = process): void => {
    target.on(RELOAD_SIGNAL, () => {
        void reload();
    });
};
