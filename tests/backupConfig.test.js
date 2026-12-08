import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    BackupConfigError,
    DEFAULT_RETENTION_DAYS,
    MAX_RETENTION_DAYS,
    readBackupConfig,
    readCompareConfig,
    readMirrorConfig,
    readRestoreConfig,
} from '../Utils/Backup/backupConfig.js';

const baseEnv = { MONGO_URI: 'mongodb://localhost/sekai', BACKUP_DIR: '/backups' };

test('reads uri and directory and defaults retention to 14 days', () => {
    assert.deepEqual(readBackupConfig(baseEnv), {
        mongoUri: 'mongodb://localhost/sekai',
        directory: '/backups',
        retentionDays: DEFAULT_RETENTION_DAYS,
        copyDirectory: null,
        mirrorUri: null,
    });
});

test('reads the copy folder and the mirror when set', () => {
    const config = readBackupConfig({ ...baseEnv, BACKUP_COPY_DIR: ' /copies ', MIRROR_URI: ' mongodb://m/x_mirror ' });
    assert.equal(config.copyDirectory, '/copies');
    assert.equal(config.mirrorUri, 'mongodb://m/x_mirror');
    assert.equal(readBackupConfig({ ...baseEnv, BACKUP_COPY_DIR: '  ' }).copyDirectory, null);
});

test('the mirror job needs MIRROR_URI', () => {
    assert.equal(
        readMirrorConfig({ ...baseEnv, MIRROR_URI: 'mongodb://m/x_mirror' }).mirrorUri,
        'mongodb://m/x_mirror',
    );
    assert.throws(() => readMirrorConfig(baseEnv), { name: 'BackupConfigError', message: 'MIRROR_URI must be set' });
});

test('trims surrounding whitespace from values', () => {
    const config = readBackupConfig({ MONGO_URI: '  mongodb://x  ', BACKUP_DIR: ' /b ' });
    assert.equal(config.mongoUri, 'mongodb://x');
    assert.equal(config.directory, '/b');
});

test('blank retention falls back to the default', () => {
    assert.equal(readBackupConfig({ ...baseEnv, BACKUP_RETENTION_DAYS: '  ' }).retentionDays, DEFAULT_RETENTION_DAYS);
});

test('accepts retention at both limits', () => {
    assert.equal(readBackupConfig({ ...baseEnv, BACKUP_RETENTION_DAYS: '1' }).retentionDays, 1);
    assert.equal(
        readBackupConfig({ ...baseEnv, BACKUP_RETENTION_DAYS: String(MAX_RETENTION_DAYS) }).retentionDays,
        MAX_RETENTION_DAYS,
    );
});

for (const value of ['0', '-3', '2.5', 'abc', String(MAX_RETENTION_DAYS + 1)]) {
    test(`rejects retention ${value}`, () => {
        assert.throws(() => readBackupConfig({ ...baseEnv, BACKUP_RETENTION_DAYS: value }), BackupConfigError);
    });
}

for (const key of ['MONGO_URI', 'BACKUP_DIR']) {
    test(`requires ${key}`, () => {
        assert.throws(() => readBackupConfig({ ...baseEnv, [key]: undefined }), {
            name: 'BackupConfigError',
            message: `${key} must be set`,
        });
        assert.throws(() => readBackupConfig({ ...baseEnv, [key]: '   ' }), BackupConfigError);
    });
}

test('restore takes a backup folder and a target uri', () => {
    assert.deepEqual(readRestoreConfig(['/b/sekai-1', 'mongodb://localhost/scratch']), {
        backupPath: '/b/sekai-1',
        targetUri: 'mongodb://localhost/scratch',
        database: null,
    });
});

test('restore reads the target from a named .env line', () => {
    const env = { LOCAL_MONGO_URI: ' mongodb://local/sekai ' };
    assert.deepEqual(readRestoreConfig(['/b/sekai-1', 'LOCAL_MONGO_URI', '--database', 'sekai_rehearsal'], env), {
        backupPath: '/b/sekai-1',
        targetUri: 'mongodb://local/sekai',
        database: 'sekai_rehearsal',
    });
    assert.throws(() => readRestoreConfig(['/b/sekai-1', 'LOCAL_MONGO_URI']), {
        name: 'BackupConfigError',
        message: 'LOCAL_MONGO_URI is not set in .env',
    });
    assert.throws(() => readRestoreConfig(['/b/sekai-1', 'BLANK'], { BLANK: '  ' }), /BLANK is not set/);
});

test('restore refuses a bad database name, unknown options and extra arguments', () => {
    const target = ['/b/sekai-1', 'mongodb://x/y'];
    assert.throws(() => readRestoreConfig([...target, '--database', 'a/b']), /--database must be/);
    assert.throws(() => readRestoreConfig([...target, '--database', 'x'.repeat(64)]), /--database must be/);
    assert.throws(() => readRestoreConfig([...target, '--drop']), /Usage: npm run restore/);
    assert.throws(() => readRestoreConfig([...target, 'extra']), /Usage: npm run restore/);
});

test('compare defaults to MONGO_URI and takes another named line', () => {
    const env = { MONGO_URI: 'mongodb://live/sekai', LOCAL_MONGO_URI: 'mongodb://local/sekai' };
    assert.deepEqual(readCompareConfig(['/b/sekai-1'], env), {
        backupPath: '/b/sekai-1',
        targetUri: 'mongodb://live/sekai',
        database: null,
    });
    assert.equal(readCompareConfig(['/b/sekai-1', 'LOCAL_MONGO_URI'], env).targetUri, 'mongodb://local/sekai');
    assert.throws(() => readCompareConfig([]), /Usage: npm run db:compare/);
    assert.throws(() => readCompareConfig(['/b/sekai-1']), /MONGO_URI is not set/);
});

test('restore refuses to run without both arguments', () => {
    assert.throws(() => readRestoreConfig([]), BackupConfigError);
    assert.throws(() => readRestoreConfig(['/b/sekai-1']), /Usage/);
});
