import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MongoClient } from 'mongodb';
import mongoose from 'mongoose';
import { MIGRATIONS } from '../../DB/Migrations/index.ts';
import { createBackup } from '../../Utils/Backup/backupStore.js';
import { runMigrateCli } from '../../Utils/Migrations/main.ts';
import { createMigrator } from '../../Utils/Migrations/migrator.ts';
import { rehearse } from '../../Utils/Migrations/rehearsal.ts';
import { startDatabase } from '../support/database.js';

let database;
let client;
let live;
let db;
let directory;

before(async () => {
    database = await startDatabase('sekai');
    await mongoose.disconnect();
    client = await MongoClient.connect(database.uri);
    live = client.db();
    db = client.db('sekai_rehearsal');
    await live.collection('users').insertOne({
        discordId: '100000000000000001',
        strikes: 0,
        isOnHiatus: false,
        isDeboarded: false,
        profileVisibility: 'private',
        roles: [],
    });
});

beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'sekai-rehearsal-'));
});

after(async () => {
    await client.close();
    await database.stop();
});

const addsIndex = (down = async (context) => context.db.collection('users').dropIndex('rehearsed_1')) => ({
    id: '9999-rehearsed',
    description: 'an index',
    up: async (context) => void (await context.db.collection('users').createIndex({ rehearsed: 1 })),
    down,
    verify: async () => {},
});

const lock = { claim: async () => true, release: async () => {} };

const run = async (migrations) => {
    const lines = [];
    const migrator = createMigrator({
        db,
        migrations,
        lock,
        backup: async () => 'none',
        log: { info: () => {} },
    });
    const done = rehearse({ db, directory, migrator, print: (line) => lines.push(line) });
    return { lines, done };
};

const rehearsalIsGone = async () => assert.deepEqual(await db.listCollections().toArray(), []);

describe('rehearsing the migrations of a release', () => {
    test('goes up, down and up again on a copy of the newest backup, then removes it', async () => {
        await createBackup(live, { directory });
        await db.collection('leftover').insertOne({});
        const { lines, done } = await run([...MIGRATIONS, addsIndex()]);
        await done;
        assert.match(lines[0], /^Restored .*sekai-\S+ into sekai_rehearsal$/);
        assert.deepEqual(lines.slice(1), [
            'Up: 9999-rehearsed',
            'Down: 9999-rehearsed',
            'Up again: 9999-rehearsed',
            'Rehearsal passed',
        ]);
        await rehearsalIsGone();
        assert.equal(await live.collection('users').countDocuments(), 1);
        assert.equal(
            (await live.collection('users').indexes()).some(({ name }) => name === 'rehearsed_1'),
            false,
        );
    });

    test('fails when going down leaves something behind, and still removes the copy', async () => {
        await createBackup(live, { directory });
        const { done } = await run([...MIGRATIONS, addsIndex(async () => {})]);
        await assert.rejects(done, /RehearsalFailedError|did not give the backup's counts and indexes: users/);
        await rehearsalIsGone();
        const extra = {
            ...addsIndex(async () => {}),
            up: async (context) => void (await context.db.collection('added').insertOne({})),
        };
        await assert.rejects((await run([...MIGRATIONS, extra])).done, /counts and indexes: added/);
    });

    test('refuses a backup from before migrations', async () => {
        const old = client.db('sekai_old');
        await old.collection('users').insertOne({ discordId: '1' });
        await createBackup(old, { directory });
        await assert.rejects((await run([addsIndex()])).done, /no state to go back to/);
        await rehearsalIsGone();
    });

    test('npm run migrate -- rehearse uses sekai_rehearsal and says when there is nothing new', async () => {
        await createBackup(live, { directory });
        const printed = [];
        const errors = [];
        const output = { print: (line) => printed.push(line), error: (line) => errors.push(line) };
        const env = { MONGO_URI: database.uri, MIGRATE_MONGO_URI: database.uri, BACKUP_DIR: directory };
        assert.equal(await runMigrateCli(['rehearse'], env, output), 0, errors.join());
        assert.equal(printed[1], 'This release has no new migrations');
        assert.equal(await runMigrateCli(['rehearse', '--database', 'x_rehearsal'], env, output), 1);
        assert.match(errors[0], /rehearse always uses its own database/);
        await rm(directory, { recursive: true });
    });
});
