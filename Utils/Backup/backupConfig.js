import { parseArgs } from 'node:util';

export const DEFAULT_RETENTION_DAYS = 14;
export const MAX_RETENTION_DAYS = 3650;

export class BackupConfigError extends Error {
    constructor(message) {
        super(message);
        this.name = 'BackupConfigError';
    }
}

const requireValue = (env, key) => {
    const value = env[key]?.trim();
    if (!value) {
        throw new BackupConfigError(`${key} must be set`);
    }
    return value;
};

const readRetentionDays = (raw) => {
    if (raw === undefined || raw.trim() === '') {
        return DEFAULT_RETENTION_DAYS;
    }
    const days = Number(raw);
    if (!Number.isInteger(days) || days < 1 || days > MAX_RETENTION_DAYS) {
        throw new BackupConfigError(`BACKUP_RETENTION_DAYS must be a whole number from 1 to ${MAX_RETENTION_DAYS}`);
    }
    return days;
};

const readDirectory = (env) => {
    const directory = env.BACKUP_DIR?.trim();
    if (!directory) {
        throw new BackupConfigError('BACKUP_DIR must be set');
    }
    return directory;
};

const optionalValue = (env, key) => env[key]?.trim() || null;

export const readBackupConfig = (env) => ({
    mongoUri: requireValue(env, 'MONGO_URI'),
    directory: readDirectory(env),
    retentionDays: readRetentionDays(env.BACKUP_RETENTION_DAYS),
    copyDirectory: optionalValue(env, 'BACKUP_COPY_DIR'),
    mirrorUri: optionalValue(env, 'MIRROR_URI'),
});

export const readMirrorConfig = (env) => {
    const config = readBackupConfig(env);
    if (!config.mirrorUri) {
        throw new BackupConfigError('MIRROR_URI must be set');
    }
    return config;
};

const ENV_NAME = /^[A-Z][A-Z0-9_]*$/;
const DATABASE_NAME = /^[A-Za-z0-9_-]{1,63}$/;

const RESTORE_USAGE =
    'Usage: npm run restore -- <backup folder> <target mongodb uri, or the name of a .env line holding one> [--database <name>]';
const COMPARE_USAGE =
    'Usage: npm run db:compare -- <backup folder> [name of the .env line holding the uri, default MONGO_URI] [--database <name>]';

const readTargetArgs = (args, usage) => {
    try {
        return parseArgs({ args, allowPositionals: true, options: { database: { type: 'string' } } });
    } catch {
        throw new BackupConfigError(usage);
    }
};

const resolveUri = (target, env) => {
    if (!ENV_NAME.test(target)) {
        return target;
    }
    const uri = env[target]?.trim();
    if (!uri) {
        throw new BackupConfigError(`${target} is not set in .env`);
    }
    return uri;
};

const readDatabase = (database) => {
    if (database !== undefined && !DATABASE_NAME.test(database)) {
        throw new BackupConfigError('--database must be letters, digits, _ or -, at most 63 characters');
    }
    return database ?? null;
};

const readTarget = (args, env, usage, defaultTarget) => {
    const { values, positionals } = readTargetArgs(args, usage);
    const [backupPath, target = defaultTarget] = positionals;
    if (!backupPath || !target || positionals.length > 2) {
        throw new BackupConfigError(usage);
    }
    return { backupPath, targetUri: resolveUri(target, env), database: readDatabase(values.database) };
};

export const readRestoreConfig = (args, env = {}) => readTarget(args, env, RESTORE_USAGE, undefined);

export const readCompareConfig = (args, env = {}) => readTarget(args, env, COMPARE_USAGE, 'MONGO_URI');
