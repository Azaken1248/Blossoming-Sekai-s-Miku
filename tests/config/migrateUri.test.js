import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findConfigProblems } from '../../Config/check.ts';

const MONGO_URI = 'mongodb://127.0.0.1:27017/sekai';
const BACKUP = { MONGO_URI, BACKUP_DIR: '/backups' };

test('migrations may log in as another user, but only to the same database', () => {
    const admin = 'mongodb://migrator:pw@127.0.0.1:27017/sekai?authSource=admin';
    assert.deepEqual(findConfigProblems('migrate', { ...BACKUP, MIGRATE_MONGO_URI: admin }), []);
    assert.deepEqual(
        findConfigProblems('migrate', { ...BACKUP, MIGRATE_MONGO_URI: 'mongodb+srv://m@cluster.example/other' }),
        ['MIGRATE_MONGO_URI: must name the same database as MONGO_URI'],
    );
    assert.deepEqual(
        findConfigProblems('migrate', {
            MONGO_URI: 'mongodb://127.0.0.1:27017',
            BACKUP_DIR: '/backups',
            MIGRATE_MONGO_URI: 'mongodb://127.0.0.1:27018/?authSource=admin',
        }),
        [],
    );
    assert.deepEqual(findConfigProblems('migrate', { ...BACKUP, MIGRATE_MONGO_URI: 'mongodb://127.0.0.1:27017' }), [
        'MIGRATE_MONGO_URI: must name the same database as MONGO_URI',
    ]);
    assert.deepEqual(findConfigProblems('migrate', { ...BACKUP, MIGRATE_MONGO_URI: 'http://x' }), [
        'MIGRATE_MONGO_URI: must be a mongodb:// or mongodb+srv:// address',
    ]);
    assert.deepEqual(findConfigProblems('backup', { ...BACKUP, MIGRATE_MONGO_URI: 'mongodb://h/other' }), []);
});
