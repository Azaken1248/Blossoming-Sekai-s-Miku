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
import { type MigrateCommand, parseMigrateArgs, runMigrateCommand } from './cli.ts';
import { createMigrator } from './migrator.ts';

export interface MigrateOutput {
    print(line: string): void;
    error(line: string): void;
}

const backUp = async (db: Db, directory: string): Promise<string> => {
    const written = (await createBackup(db, { directory })) as { readonly path: string; readonly name: string };
    await verifyBackup(written.path);
    return written.name;
};

const migratorFor = ({ database }: MigrateCommand, directory: string) => {
    const db = database === undefined ? (mongoose.connection.db as Db) : mongoose.connection.getClient().db(database);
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
            await runMigrateCommand(command, migratorFor(command, directory), (line) => {
                output.print(line);
            });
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
