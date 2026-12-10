import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import {
    compareWithBackup,
    copyBackup,
    createBackup,
    databaseSize,
    newestBackup,
    restoreBackup,
} from '../Utils/Backup/backupStore.js';

const { MongoClient } = mongoose.mongo;
const NOW = new Date('2026-11-22T03:00:00.000Z');

let mongod;
let client;
let workDir;

before(async () => {
    mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 60_000 } });
    client = await new MongoClient(mongod.getUri()).connect();
    workDir = await mkdtemp(path.join(tmpdir(), 'sekai-copy-'));
});

after(async () => {
    await client.close();
    await mongod.stop();
    await rm(workDir, { recursive: true, force: true });
});

const freshDir = (name) => mkdtemp(path.join(workDir, `${name}-`));

describe('newestBackup', () => {
    test('picks the newest finished backup and skips partial ones', async () => {
        const dir = await freshDir('newest');
        for (const name of ['sekai-20261120T030000Z', 'sekai-20261121T030000Z', 'sekai-20261122T030000Z.partial']) {
            await mkdir(path.join(dir, name));
        }
        await writeFile(path.join(dir, 'sekai-20261123T030000Z'), '');
        assert.equal(await newestBackup(dir), path.join(dir, 'sekai-20261121T030000Z'));
    });

    test('fails when there is no finished backup', async () => {
        const dir = await freshDir('none');
        await mkdir(path.join(dir, 'sekai-20261122T030000Z.partial'));
        await assert.rejects(newestBackup(dir), { name: 'BackupFormatError', message: `No finished backup in ${dir}` });
    });
});

describe('copyBackup', () => {
    const makeBackup = async (name) => {
        const db = client.db(`copy_${name}`);
        await db.collection('users').insertMany([{ a: 1 }, { a: 2 }]);
        return createBackup(db, { directory: await freshDir(`copy-src-${name}`), now: NOW });
    };

    test('copies, verifies and names the copy like the original', async () => {
        const { path: backupPath } = await makeBackup('ok');
        const target = path.join(await freshDir('copy-dst'), 'nested');
        const copied = await copyBackup(backupPath, target);
        assert.equal(copied.path, path.join(target, 'sekai-20261122T030000Z'));
        assert.deepEqual(copied.verified, [{ name: 'users', count: 2 }]);
        assert.deepEqual(await readdir(target), ['sekai-20261122T030000Z']);
    });

    test('leaves nothing behind when the copy does not verify', async () => {
        const { path: backupPath } = await makeBackup('broken');
        await writeFile(path.join(backupPath, '0001.ejson.gz'), gzipSync('{"a":1}\n'));
        const target = await freshDir('copy-broken');
        await assert.rejects(copyBackup(backupPath, target), { name: 'BackupFormatError' });
        assert.deepEqual(await readdir(target), []);
    });
});

describe('compareWithBackup', () => {
    const prepare = async (name) => {
        const source = client.db(`compare_${name}_source`);
        await source.collection('users').insertMany([{ discordId: '1' }, { discordId: '2' }]);
        await source.collection('users').createIndex({ discordId: 1 }, { unique: true });
        await source.collection('leases').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
        const { path: backupPath } = await createBackup(source, { directory: await freshDir(`compare-${name}`) });
        const target = client.db(`compare_${name}_target`);
        await restoreBackup(target, backupPath);
        return { backupPath, target };
    };

    test('matches a fresh restore exactly', async () => {
        const { backupPath, target } = await prepare('same');
        const result = await compareWithBackup(target, backupPath);
        assert.equal(result.matches, true);
        assert.deepEqual(result.extraCollections, []);
        assert.deepEqual(
            result.collections.map(({ name, count, expected, matches }) => [name, count, expected, matches]),
            [
                ['leases', 0, 0, true],
                ['users', 2, 2, true],
            ],
        );
    });

    test('finds wrong counts, missing and extra indexes and collections', async () => {
        const { backupPath, target } = await prepare('diff');
        await target.collection('users').insertOne({ discordId: '3' });
        await target.collection('users').dropIndex('discordId_1');
        await target.collection('users').createIndex({ username: 1 });
        await target.collection('leases').drop();
        await target.collection('stray').insertOne({});
        const result = await compareWithBackup(target, backupPath);
        assert.equal(result.matches, false);
        assert.deepEqual(result.extraCollections, ['stray']);
        const [leases, users] = result.collections;
        assert.deepEqual(leases, {
            name: 'leases',
            exists: false,
            expected: 0,
            count: 0,
            missingIndexes: ['expiresAt_1'],
            extraIndexes: [],
            matches: false,
        });
        assert.deepEqual(
            [users.count, users.missingIndexes, users.extraIndexes, users.matches],
            [3, ['discordId_1'], ['username_1'], false],
        );
    });

    test('keeps the lock collection and its indexes but none of its locks, and ignores live locks', async () => {
        const source = client.db('compare_locks_source');
        await source.collection('leases').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
        await source.collection('leases').insertOne({ _id: 'migrations', owner: 'migrate', expiresAt: new Date() });
        const { path: backupPath, manifest } = await createBackup(source, {
            directory: await freshDir('compare-locks'),
        });
        assert.deepEqual(
            manifest.collections.map(({ name, count }) => [name, count]),
            [['leases', 0]],
        );
        const target = client.db('compare_locks_target');
        await restoreBackup(target, backupPath);
        assert.equal(await target.collection('leases').countDocuments(), 0);
        await target.collection('leases').insertOne({ _id: 'scheduler', owner: 'bot', expiresAt: new Date() });
        const result = await compareWithBackup(target, backupPath);
        assert.deepEqual(
            result.collections.map(({ name, count, expected, matches }) => [name, count, expected, matches]),
            [['leases', 1, 0, true]],
        );
        assert.equal(result.matches, true);
    });

    test('an index with the same name but other options does not match', async () => {
        const { backupPath, target } = await prepare('options');
        await target.collection('users').dropIndex('discordId_1');
        await target.collection('users').createIndex({ discordId: 1 });
        const [, users] = (await compareWithBackup(target, backupPath)).collections;
        assert.deepEqual([users.missingIndexes, users.extraIndexes], [['discordId_1'], ['discordId_1']]);
    });

    test('only extra collections are enough to differ', async () => {
        const { backupPath, target } = await prepare('stray');
        await target.collection('stray').insertOne({});
        const result = await compareWithBackup(target, backupPath);
        assert.equal(
            result.collections.every(({ matches }) => matches),
            true,
        );
        assert.equal(result.matches, false);
    });
});

describe('databaseSize', () => {
    test('reports data, storage and index size in megabytes', async () => {
        const db = client.db('size_check');
        await db.collection('users').insertOne({ a: 1 });
        const size = await databaseSize(db);
        assert.deepEqual(Object.keys(size), ['dataMB', 'storageMB', 'indexMB']);
        assert.ok(Object.values(size).every((value) => Number.isFinite(value) && value >= 0));
    });
});
