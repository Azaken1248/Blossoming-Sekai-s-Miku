import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import type { Db } from 'mongodb';
import type { Direction, Migration } from '../../DB/Migrations/types.ts';
import type { LeaseRepository } from '../DBUtils/leases.ts';

export const HISTORY = 'migrations';
export const LOCK = 'migrations';
export const LOCK_MS = 30 * 60 * 1000;

export interface AppliedMigration {
    readonly _id: string;
    readonly appliedAt: Date;
    readonly ms: number;
    readonly backup: string;
}

export interface MigrationState {
    readonly applied: readonly AppliedMigration[];
    readonly pending: readonly string[];
    readonly unknown: readonly string[];
}

export interface MigrationRun {
    readonly backup: string | null;
    readonly ids: readonly string[];
}

export interface MigrationLog {
    info(fields: object, message: string): void;
}

export interface MigratorDependencies {
    readonly db: Db;
    readonly migrations: readonly Migration[];
    readonly lock: LeaseRepository;
    readonly backup: () => Promise<string>;
    readonly log: MigrationLog;
    readonly owner?: string;
    readonly now?: () => number;
}

export class MigrationListError extends Error {
    constructor(ids: readonly string[]) {
        super(`Migration ids must be unique and in order: ${ids.join(', ')}`);
        this.name = 'MigrationListError';
    }
}

export class MigrationLockedError extends Error {
    constructor() {
        super('Another migration run holds the lock; wait for it to finish');
        this.name = 'MigrationLockedError';
    }
}

export class UnknownMigrationsError extends Error {
    constructor(ids: readonly string[]) {
        super(
            `The database has migrations this code does not know: ${ids.join(', ')}. Deploy the code that has them first`,
        );
        this.name = 'UnknownMigrationsError';
    }
}

export class OutOfOrderError extends Error {
    constructor(pending: string, newest: string) {
        super(`${pending} is pending but older than the applied ${newest}; give it a newer id`);
        this.name = 'OutOfOrderError';
    }
}

export class NotAppliedError extends Error {
    constructor(id: string) {
        super(`${id} is not applied, so there is nothing to go back to`);
        this.name = 'NotAppliedError';
    }
}

export class MigrationFailedError extends Error {
    readonly id: string;
    readonly step: Direction | 'verify';
    readonly backup: string;

    constructor(id: string, step: Direction | 'verify', cause: unknown, backup: string) {
        super(`${id} failed during ${step}: ${String(cause)}. Backup taken before the run: ${backup}`, { cause });
        this.name = 'MigrationFailedError';
        this.id = id;
        this.step = step;
        this.backup = backup;
    }
}

export const readState = async (db: Db, migrations: readonly Migration[]): Promise<MigrationState> => {
    const applied = await db.collection<AppliedMigration>(HISTORY).find().sort({ _id: 1 }).toArray();
    const done = new Set(applied.map(({ _id }) => _id));
    const known = new Set(migrations.map(({ id }) => id));
    return {
        applied,
        pending: migrations.filter(({ id }) => !done.has(id)).map(({ id }) => id),
        unknown: applied.filter(({ _id }) => !known.has(_id)).map(({ _id }) => _id),
    };
};

const checkList = (migrations: readonly Migration[]): void => {
    const ids = migrations.map(({ id }) => id);
    if (ids.some((id, index) => index > 0 && id <= (ids[index - 1] as string))) throw new MigrationListError(ids);
};

const refuseUnknown = (state: MigrationState): void => {
    if (state.unknown.length > 0) throw new UnknownMigrationsError(state.unknown);
};

interface Runner {
    readonly locked: (work: (state: MigrationState) => Promise<MigrationRun>) => Promise<MigrationRun>;
    readonly run: (id: string, direction: Direction, backup: string) => Promise<number>;
    readonly takeBackup: () => Promise<string>;
    readonly record: (id: string, ms: number, backup: string) => Promise<void>;
    readonly forget: (id: string) => Promise<void>;
    readonly log: MigrationLog;
}

const step = async (id: string, name: Direction | 'verify', backup: string, work: () => Promise<void>) => {
    try {
        await work();
    } catch (cause) {
        throw new MigrationFailedError(id, name, cause, backup);
    }
};

const createRunner = (dependencies: MigratorDependencies): Runner => {
    const { db, migrations, lock, log } = dependencies;
    const owner = dependencies.owner ?? `${hostname()}:${String(process.pid)}:${randomUUID()}`;
    const now = dependencies.now ?? Date.now;
    const history = db.collection<AppliedMigration>(HISTORY);
    const byId = new Map(migrations.map((migration) => [migration.id, migration]));
    return {
        log,
        locked: async (work) => {
            if (!(await lock.claim(LOCK, owner, LOCK_MS))) throw new MigrationLockedError();
            try {
                const state = await readState(db, migrations);
                refuseUnknown(state);
                return await work(state);
            } finally {
                await lock.release(LOCK, owner);
            }
        },
        run: async (id, direction, backup) => {
            const migration = byId.get(id) as Migration;
            const started = now();
            log.info(
                { event: 'migrate.start', id, direction },
                `${direction === 'up' ? 'Applying' : 'Reverting'} ${id}`,
            );
            await step(id, direction, backup, () => migration[direction]({ db }));
            await step(id, 'verify', backup, () => migration.verify({ db }, direction));
            return now() - started;
        },
        takeBackup: async () => {
            const backup = await dependencies.backup();
            log.info({ event: 'migrate.backup', backup }, `Backup ${backup} taken`);
            return backup;
        },
        record: async (id, ms, backup) => {
            await history.insertOne({ _id: id, appliedAt: new Date(now()), ms, backup });
        },
        forget: async (id) => {
            await history.deleteOne({ _id: id });
        },
    };
};

const up = (runner: Runner) =>
    runner.locked(async ({ applied, pending }) => {
        const first = pending[0];
        if (first === undefined) return { backup: null, ids: [] };
        const newest = applied.at(-1)?._id;
        if (newest !== undefined && first < newest) throw new OutOfOrderError(first, newest);
        const backup = await runner.takeBackup();
        for (const id of pending) {
            const ms = await runner.run(id, 'up', backup);
            await runner.record(id, ms, backup);
            runner.log.info({ event: 'migrate.applied', id, ms }, `Applied ${id} in ${String(ms)} ms`);
        }
        return { backup, ids: pending };
    });

const down = (runner: Runner, to?: string) =>
    runner.locked(async ({ applied }) => {
        const ids = applied.map(({ _id }) => _id);
        if (to !== undefined && !ids.includes(to)) throw new NotAppliedError(to);
        const targets = (to === undefined ? ids.slice(-1) : ids.slice(ids.indexOf(to) + 1)).reverse();
        if (targets.length === 0) return { backup: null, ids: [] };
        const backup = await runner.takeBackup();
        for (const id of targets) {
            const ms = await runner.run(id, 'down', backup);
            await runner.forget(id);
            runner.log.info({ event: 'migrate.reverted', id, ms }, `Reverted ${id} in ${String(ms)} ms`);
        }
        return { backup, ids: targets };
    });

export const createMigrator = (dependencies: MigratorDependencies) => {
    checkList(dependencies.migrations);
    const runner = createRunner(dependencies);
    return {
        status: () => readState(dependencies.db, dependencies.migrations),
        up: () => up(runner),
        down: (to?: string) => down(runner, to),
    };
};

export type Migrator = ReturnType<typeof createMigrator>;
