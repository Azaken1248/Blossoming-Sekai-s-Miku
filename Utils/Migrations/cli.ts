import { parseArgs } from 'node:util';
import type { MigrationRun, Migrator } from './migrator.ts';

export const USAGE =
    'Usage: npm run migrate -- status | up | down [--to <id>] [--database <name>_rehearsal] | rehearse';
export const REHEARSAL_SUFFIX = '_rehearsal';

export interface MigrateCommand {
    readonly name: 'status' | 'up' | 'down' | 'rehearse';
    readonly to?: string;
    readonly database?: string;
}

export class MigrateUsageError extends Error {
    constructor(problem: string) {
        super(`${problem}. ${USAGE}`);
        this.name = 'MigrateUsageError';
    }
}

const NAMES = new Set(['status', 'up', 'down', 'rehearse']);

const readArgs = (args: readonly string[]) => {
    try {
        return parseArgs({
            args: [...args],
            allowPositionals: true,
            options: { to: { type: 'string' }, database: { type: 'string' } },
        });
    } catch (error) {
        throw new MigrateUsageError((error as Error).message);
    }
};

export const parseMigrateArgs = (args: readonly string[]): MigrateCommand => {
    const { positionals, values } = readArgs(args);
    const [name, ...extra] = positionals;
    if (name === undefined || !NAMES.has(name) || extra.length > 0) throw new MigrateUsageError('Give one command');
    if (values.to !== undefined && name !== 'down') throw new MigrateUsageError('--to only goes with down');
    if (values.database !== undefined && name === 'rehearse') {
        throw new MigrateUsageError('rehearse always uses its own database');
    }
    if (values.database !== undefined && !values.database.endsWith(REHEARSAL_SUFFIX)) {
        throw new MigrateUsageError(`--database only takes a rehearsal database, ending in ${REHEARSAL_SUFFIX}`);
    }
    return {
        name: name as MigrateCommand['name'],
        ...(values.to === undefined ? {} : { to: values.to }),
        ...(values.database === undefined ? {} : { database: values.database }),
    };
};

const describeRun = (run: MigrationRun, verb: string, none: string): string =>
    run.backup === null ? none : `${verb} ${run.ids.join(', ')} (backup ${run.backup})`;

export const runMigrateCommand = async (
    command: MigrateCommand,
    migrator: Migrator,
    print: (line: string) => void,
): Promise<void> => {
    if (command.name === 'up') {
        print(describeRun(await migrator.up(), 'Applied', 'Nothing to apply'));
        return;
    }
    if (command.name === 'down') {
        print(describeRun(await migrator.down(command.to), 'Reverted', 'Nothing to revert'));
        return;
    }
    const { applied, pending, unknown } = await migrator.status();
    for (const { _id, appliedAt, backup } of applied) {
        print(`${unknown.includes(_id) ? 'unknown' : 'applied'}  ${_id}  ${appliedAt.toISOString()}  backup ${backup}`);
    }
    for (const id of pending) print(`pending  ${id}`);
    print(pending.length === 0 ? 'Up to date' : `${String(pending.length)} pending`);
};
