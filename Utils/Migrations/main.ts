import mongoose from 'mongoose';
import connectDB, { disconnectDB } from '../../DB/db.js';
import { MIGRATIONS } from '../../DB/Migrations/index.ts';
import Lease from '../../DB/Schemas/lease.ts';
import { logger } from '../../Runtime/logger.ts';
import { readBackupConfig } from '../Backup/backupConfig.js';
import { createBackup, verifyBackup } from '../Backup/backupStore.js';
import { createLeaseRepository } from '../DBUtils/leases.ts';
import { parseMigrateArgs, runMigrateCommand } from './cli.ts';
import { createMigrator } from './migrator.ts';

export interface MigrateOutput {
    print(line: string): void;
    error(line: string): void;
}

export const runMigrateCli = async (
    args: readonly string[],
    env: NodeJS.ProcessEnv,
    output: MigrateOutput,
): Promise<number> => {
    try {
        const command = parseMigrateArgs(args);
        const { directory } = readBackupConfig(env) as { readonly directory: string };
        await connectDB({ checkMigrations: false });
        try {
            const db = mongoose.connection.db as NonNullable<typeof mongoose.connection.db>;
            const migrator = createMigrator({
                db,
                migrations: MIGRATIONS,
                lock: createLeaseRepository({ leases: Lease }),
                backup: async () => {
                    const written = (await createBackup(db, { directory })) as {
                        readonly path: string;
                        readonly name: string;
                    };
                    await verifyBackup(written.path);
                    return written.name;
                },
                log: logger,
            });
            await runMigrateCommand(command, migrator, (line) => {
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
