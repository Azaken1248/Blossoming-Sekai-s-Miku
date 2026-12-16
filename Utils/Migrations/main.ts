import type { Db } from 'mongodb';
import mongoose from 'mongoose';
import connectDB, { disconnectDB } from '../../DB/db.js';
import { MIGRATIONS } from '../../DB/Migrations/index.ts';
import Lease from '../../DB/Schemas/lease.ts';
import { rawValue } from '../../Config/variables.ts';
import { logger } from '../../Runtime/logger.ts';
import { readBackupConfig } from '../Backup/backupConfig.js';
import { createBackup, verifyBackup } from '../Backup/backupStore.js';
import { createLeaseRepository } from '../DBUtils/leases.ts';
import { parseMigrateArgs, runMigrateCommand } from './cli.ts';
import { createMigrator } from './migrator.ts';
import { REHEARSAL_DATABASE, rehearse } from './rehearsal.ts';

export interface MigrateOutput {
    print(line: string): void;
    error(line: string): void;
}

const backUp = async (db: Db, directory: string): Promise<string> => {
    const written = (await createBackup(db, { directory })) as { readonly path: string; readonly name: string };
    await verifyBackup(written.path);
    return written.name;
};

const databaseFor = (name: string | undefined): Db =>
    name === undefined ? (mongoose.connection.db as Db) : mongoose.connection.getClient().db(name);

const migratorFor = (database: string | undefined, directory: string) => {
    const db = databaseFor(database);
    return createMigrator({
        db,
        migrations: MIGRATIONS,
        lock: createLeaseRepository({ leases: Lease }),
        backup:
            database === undefined
                ? () => backUp(db, directory)
                : () => Promise.resolve(`none (rehearsal on ${database})`),
        log: logger,
    });
};

const runRehearsal = (directory: string, print: (line: string) => void): Promise<void> =>
    rehearse({
        db: databaseFor(REHEARSAL_DATABASE),
        directory,
        migrator: migratorFor(REHEARSAL_DATABASE, directory),
        print,
    });

export const runMigrateCli = async (
    args: readonly string[],
    env: NodeJS.ProcessEnv,
    output: MigrateOutput,
): Promise<number> => {
    try {
        const command = parseMigrateArgs(args);
        const { directory } = readBackupConfig(env) as { readonly directory: string };
        await connectDB({ checkMigrations: false, uri: rawValue(env, 'MIGRATE_MONGO_URI')?.trim() });
        try {
            const print = (line: string) => {
                output.print(line);
            };
            if (command.name === 'rehearse') await runRehearsal(directory, print);
            else await runMigrateCommand(command, migratorFor(command.database, directory), print);
        } finally {
            await disconnectDB();
        }
        return 0;
    } catch (error) {
        const { name, message } = error as Error;
        output.error(`${name}: ${message}`);
        return 1;
    }
};
