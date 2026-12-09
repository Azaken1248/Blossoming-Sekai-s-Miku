import { parseArgs } from 'node:util';
import type { MigrationRun, Migrator } from './migrator.ts';

export const USAGE = 'Usage: npm run migrate -- status | up | down [--to <id>]';

export type MigrateCommand = { readonly name: 'status' | 'up' } | { readonly name: 'down'; readonly to?: string };

export class MigrateUsageError extends Error {
    constructor(problem: string) {
        super(`${problem}. ${USAGE}`);
        this.name = 'MigrateUsageError';
    }
}

const NAMES = new Set(['status', 'up', 'down']);

export const parseMigrateArgs = (args: readonly string[]): MigrateCommand => {
    let parsed;
    try {
        parsed = parseArgs({ args: [...args], allowPositionals: true, options: { to: { type: 'string' } } });
    } catch (error) {
        throw new MigrateUsageError((error as Error).message);
    }
    const [name, ...extra] = parsed.positionals;
    if (name === undefined || !NAMES.has(name) || extra.length > 0) throw new MigrateUsageError('Give one command');
    const { to } = parsed.values;
    if (name !== 'down') {
        if (to !== undefined) throw new MigrateUsageError('--to only goes with down');
        return { name: name as 'status' | 'up' };
    }
    return to === undefined ? { name } : { name, to };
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
