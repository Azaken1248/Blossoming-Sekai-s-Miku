import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { MIRROR_SUFFIX, runBackup, runCompare, runMirror, runRestore } from '../Utils/Backup/backupJobs.js';
import { createBackup } from '../Utils/Backup/backupStore.js';

const { MongoClient } = mongoose.mongo;

let mongod;
let client;
let workDir;

const silentLog = () => {
    const lines = { info: [], error: [] };
    return { lines, info: (line) => lines.info.push(line), error: (line) => lines.error.push(line) };
};

const uriFor = (database) => {
    const uri = new URL(mongod.getUri());
    uri.pathname = `/${database}`;
    return uri.toString();
};

const freshDir = (name) => mkdtemp(path.join(workDir, `${name}-`));

before(async () => {
    mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 60_000 } });
    client = await new MongoClient(mongod.getUri()).connect();
    workDir = await mkdtemp(path.join(tmpdir(), 'sekai-nightly-'));
    await client
        .db('jobs_source')
        .collection('users')
        .insertMany([{ discordId: '1' }, { discordId: '2' }]);
    await client.db('jobs_source').collection('assignments').insertOne({ taskId: 't1' });
});

after(async () => {
    await client.close();
    await mongod.stop();
    await rm(workDir, { recursive: true, force: true });
});

describe('copy and mirror after the backup', () => {
    const counts = async (database) => {
        const db = client.db(database);
        const names = (await db.listCollections().toArray()).map(({ name }) => name).sort();
        return Promise.all(names.map(async (name) => [name, await db.collection(name).countDocuments()]));
    };

    test('copies the verified backup and replaces the mirror each night', async () => {
        const copies = await freshDir('copies');
        const env = {
            MONGO_URI: uriFor('jobs_source'),
            BACKUP_DIR: await freshDir('nightly'),
            BACKUP_COPY_DIR: copies,
            MIRROR_URI: uriFor(`jobs${MIRROR_SUFFIX}`),
        };
        await client.db(`jobs${MIRROR_SUFFIX}`).collection('stale').insertOne({ old: true });
        const log = silentLog();
        const result = await runBackup(env, log);
        assert.equal(path.basename(result.copied.path), path.basename(result.backupPath));
        assert.deepEqual(await readdir(copies), [path.basename(result.backupPath)]);
        assert.deepEqual(result.mirrored, result.verified);
        assert.deepEqual(await counts(`jobs${MIRROR_SUFFIX}`), [
            ['assignments', 1],
            ['users', 2],
        ]);
        assert.deepEqual(log.lines.info.slice(3), [
            'Copied to BACKUP_COPY_DIR, removed 0 old copy(s)',
            'Mirrored to MIRROR_URI (assignments=1, users=2)',
        ]);
        await runBackup(
            { ...env, BACKUP_DIR: await freshDir('nightly-again'), BACKUP_COPY_DIR: await freshDir('copies-again') },
            silentLog(),
        );
        assert.deepEqual(await counts(`jobs${MIRROR_SUFFIX}`), [
            ['assignments', 1],
            ['users', 2],
        ]);
    });

    test('a mirror without the _mirror suffix is refused and nothing there is touched', async () => {
        await client.db('jobs_precious').collection('keep').insertOne({ keep: true });
        const directory = await freshDir('refused');
        await assert.rejects(
            runBackup(
                { MONGO_URI: uriFor('jobs_source'), BACKUP_DIR: directory, MIRROR_URI: uriFor('jobs_precious') },
                silentLog(),
            ),
            (error) => {
                assert.equal(error.name, 'BackupStepsError');
                assert.equal(
                    error.message,
                    'mirror: MirrorTargetError: MIRROR_URI must name a database ending in _mirror, it names jobs_precious',
                );
                return true;
            },
        );
        assert.deepEqual(await counts('jobs_precious'), [['keep', 1]]);
        assert.equal((await readdir(directory)).length, 1);
    });

    test('a failed copy still lets the mirror run, and both failures are reported', async () => {
        const blocker = path.join(await freshDir('blocked'), 'file');
        await writeFile(blocker, '');
        const env = {
            MONGO_URI: uriFor('jobs_source'),
            BACKUP_DIR: await freshDir('both'),
            BACKUP_COPY_DIR: blocker,
            MIRROR_URI: uriFor('jobs_other'),
        };
        await assert.rejects(runBackup(env, silentLog()), (error) => {
            assert.deepEqual(
                error.failures.map(({ step }) => step),
                ['copy', 'mirror'],
            );
            assert.match(error.message, /^copy: Error: .+; mirror: MirrorTargetError: /);
            return true;
        });
    });
});

describe('runMirror', () => {
    test('mirrors the newest backup in BACKUP_DIR', async () => {
        const directory = await freshDir('mirror-job');
        await runBackup({ MONGO_URI: uriFor('jobs_source'), BACKUP_DIR: directory }, silentLog());
        const log = silentLog();
        const mirrored = await runMirror(
            { MONGO_URI: uriFor('jobs_source'), BACKUP_DIR: directory, MIRROR_URI: uriFor('manual_mirror') },
            log,
        );
        assert.deepEqual(mirrored, [
            { name: 'assignments', count: 1 },
            { name: 'users', count: 2 },
        ]);
        assert.deepEqual(log.lines.info, ['Mirrored to MIRROR_URI (assignments=1, users=2)']);
    });

    test('needs MIRROR_URI and logs to the console by default', async (t) => {
        const directory = await freshDir('mirror-console');
        await assert.rejects(runMirror({ MONGO_URI: uriFor('jobs_source'), BACKUP_DIR: directory }), {
            message: 'MIRROR_URI must be set',
        });
        await runBackup({ MONGO_URI: uriFor('jobs_source'), BACKUP_DIR: directory }, silentLog());
        const info = t.mock.method(console, 'info', () => {});
        await runMirror({ MONGO_URI: uriFor('jobs_source'), BACKUP_DIR: directory, MIRROR_URI: uriFor('c_mirror') });
        assert.equal(info.mock.callCount(), 1);
    });
});

describe('restore into a named target and compare', () => {
    test('restores through a .env line into another database, then compares', async () => {
        const { backupPath } = await runBackup(
            { MONGO_URI: uriFor('jobs_source'), BACKUP_DIR: await freshDir('named') },
            silentLog(),
        );
        const env = { LOCAL_MONGO_URI: uriFor('jobs_live') };
        await runRestore([backupPath, 'LOCAL_MONGO_URI', '--database', 'jobs_rehearsal'], silentLog(), env);
        assert.equal(await client.db('jobs_rehearsal').collection('users').countDocuments(), 2);
        assert.equal(await client.db('jobs_live').collection('users').countDocuments(), 0);

        const log = silentLog();
        const result = await runCompare([backupPath, 'LOCAL_MONGO_URI', '--database', 'jobs_rehearsal'], log, env);
        assert.equal(result.matches, true);
        assert.deepEqual(log.lines.info, ['ok   assignments: 1/1', 'ok   users: 2/2', 'Database matches the backup']);
    });

    test('compare lists every difference and fails', async () => {
        const { backupPath } = await runBackup(
            { MONGO_URI: uriFor('jobs_source'), BACKUP_DIR: await freshDir('differs') },
            silentLog(),
        );
        const target = client.db('jobs_differs');
        await target.collection('users').insertOne({ discordId: '9' });
        await target.collection('users').createIndex({ discordId: 1 });
        await target.collection('stray').insertOne({});
        const log = silentLog();
        await assert.rejects(runCompare([backupPath], log, { MONGO_URI: uriFor('jobs_differs') }), {
            name: 'CompareMismatchError',
            message: 'The database does not match the backup',
        });
        assert.deepEqual(log.lines.info, [
            'DIFF assignments: 0/1 (missing)',
            'DIFF users: 1/2 (extra indexes discordId_1)',
            'DIFF stray: not in the backup',
        ]);
    });

    test('compare reports missing indexes and logs to the console by default', async (t) => {
        const source = client.db('jobs_indexed');
        await source.collection('users').createIndex({ discordId: 1 });
        const { path: backupPath } = await createBackup(source, { directory: await freshDir('indexed') });
        await client.db('jobs_unindexed').createCollection('users');
        const log = silentLog();
        await assert.rejects(runCompare([backupPath, uriFor('jobs_unindexed')], log));
        assert.deepEqual(log.lines.info, ['DIFF users: 0/0 (missing indexes discordId_1)']);
        const info = t.mock.method(console, 'info', () => {});
        await assert.rejects(runCompare([backupPath, uriFor('jobs_unindexed')]));
        assert.equal(info.mock.callCount(), 1);
    });
});
