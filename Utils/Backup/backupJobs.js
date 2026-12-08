import mongoose from 'mongoose';
import { readBackupConfig, readCompareConfig, readMirrorConfig, readRestoreConfig } from './backupConfig.js';
import {
    compareWithBackup,
    copyBackup,
    createBackup,
    databaseSize,
    newestBackup,
    pruneBackups,
    restoreBackup,
    verifyBackup,
} from './backupStore.js';

const { MongoClient } = mongoose.mongo;

export const MIRROR_SUFFIX = '_mirror';

export class MirrorTargetError extends Error {
    constructor(database) {
        super(`MIRROR_URI must name a database ending in ${MIRROR_SUFFIX}, it names ${database}`);
        this.name = 'MirrorTargetError';
    }
}

export class BackupStepsError extends Error {
    constructor(failures) {
        super(failures.map(({ step, error }) => `${step}: ${error.name}: ${error.message}`).join('; '));
        this.name = 'BackupStepsError';
        this.failures = failures;
    }
}

export class CompareMismatchError extends Error {
    constructor() {
        super('The database does not match the backup');
        this.name = 'CompareMismatchError';
    }
}

const describeCounts = (collections) =>
    collections.map(({ name, count }) => `${name}=${count}`).join(', ') || 'no collections';

const withDatabase = async (uri, work, database = null) => {
    const client = new MongoClient(uri);
    try {
        await client.connect();
        return await work(database ? client.db(database) : client.db());
    } finally {
        await client.close();
    }
};

const mirrorInto = async (db, backupPath) => {
    if (!db.databaseName.endsWith(MIRROR_SUFFIX)) {
        throw new MirrorTargetError(db.databaseName);
    }
    await db.dropDatabase();
    return restoreBackup(db, backupPath);
};

const mirror = async (mirrorUri, backupPath, log) => {
    const mirrored = await withDatabase(mirrorUri, (db) => mirrorInto(db, backupPath));
    log.info(`Mirrored to MIRROR_URI (${describeCounts(mirrored)})`);
    return mirrored;
};

const copy = async (config, backupPath, log) => {
    const copied = await copyBackup(backupPath, config.copyDirectory);
    const removed = await pruneBackups(config.copyDirectory, { retentionDays: config.retentionDays });
    log.info(`Copied to BACKUP_COPY_DIR, removed ${removed.length} old copy(s)`);
    return copied;
};

const attempt = async (failures, step, work) => {
    try {
        return await work();
    } catch (error) {
        failures.push({ step, error });
        return null;
    }
};

export const runBackup = async (env, log = console) => {
    const config = readBackupConfig(env);
    const { backupPath, name, size } = await withDatabase(config.mongoUri, async (db) => {
        const written = await createBackup(db, { directory: config.directory });
        return { backupPath: written.path, name: written.name, size: await databaseSize(db) };
    });
    const verified = await verifyBackup(backupPath);
    const removed = await pruneBackups(config.directory, { retentionDays: config.retentionDays });
    log.info(`Backup ${name} written to BACKUP_DIR (${describeCounts(verified)})`);
    log.info(`Removed ${removed.length} backup(s) older than ${config.retentionDays} days`);
    log.info(`Database size: data ${size.dataMB} MB, storage ${size.storageMB} MB, indexes ${size.indexMB} MB`);
    const failures = [];
    const copied = config.copyDirectory ? await attempt(failures, 'copy', () => copy(config, backupPath, log)) : null;
    const mirrored = config.mirrorUri
        ? await attempt(failures, 'mirror', () => mirror(config.mirrorUri, backupPath, log))
        : null;
    if (failures.length > 0) {
        throw new BackupStepsError(failures);
    }
    return { backupPath, verified, removed, size, copied, mirrored };
};

export const runMirror = async (env, log = console) => {
    const config = readMirrorConfig(env);
    const backupPath = await newestBackup(config.directory);
    await verifyBackup(backupPath);
    return mirror(config.mirrorUri, backupPath, log);
};

export const runRestore = async (args, log = console, env = {}) => {
    const { backupPath, targetUri, database } = readRestoreConfig(args, env);
    await verifyBackup(backupPath);
    const restored = await withDatabase(targetUri, (db) => restoreBackup(db, backupPath), database);
    log.info(`Restored ${backupPath} (${describeCounts(restored)})`);
    return restored;
};

const describeRow = ({ name, exists, expected, count, missingIndexes, extraIndexes, matches }) => {
    const notes = [
        ...(exists ? [] : ['missing']),
        ...(missingIndexes.length > 0 ? [`missing indexes ${missingIndexes.join(', ')}`] : []),
        ...(extraIndexes.length > 0 ? [`extra indexes ${extraIndexes.join(', ')}`] : []),
    ];
    return `${matches ? 'ok  ' : 'DIFF'} ${name}: ${count}/${expected}${notes.length > 0 ? ` (${notes.join('; ')})` : ''}`;
};

export const runCompare = async (args, log = console, env = {}) => {
    const { backupPath, targetUri, database } = readCompareConfig(args, env);
    const result = await withDatabase(targetUri, (db) => compareWithBackup(db, backupPath), database);
    for (const row of result.collections) {
        log.info(describeRow(row));
    }
    for (const name of result.extraCollections) {
        log.info(`DIFF ${name}: not in the backup`);
    }
    if (!result.matches) {
        throw new CompareMismatchError();
    }
    log.info('Database matches the backup');
    return result;
};

export const runCli = async (job, input, log = console, { onFailure } = {}) => {
    try {
        await job(input, log);
        return 0;
    } catch (error) {
        log.error(`${error.name}: ${error.message}`);
        if (onFailure) {
            try {
                await onFailure(error);
            } catch (alertError) {
                log.error(`Alert failed: ${alertError.name}: ${alertError.message}`);
            }
        }
        return 1;
    }
};
