import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { MongoClient, ObjectId } from 'mongodb';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const run = promisify(execFile);
const REPO = path.resolve(import.meta.dirname, '..', '..');
const SCRIPT = path.join(REPO, 'scripts', 'findOrphans.js');

let server;
let client;

before(async () => {
    server = await MongoMemoryReplSet.create({
        replSet: { count: 1, storageEngine: 'wiredTiger' },
        instanceOpts: [{ launchTimeout: 60_000 }],
    });
    client = await new MongoClient(server.getUri()).connect();
});

after(async () => {
    await client.close();
    await server.stop();
});

const findOrphans = (uri, args = []) => {
    const { MONGO_URI, ...env } = process.env;
    return run(process.execPath, [SCRIPT, ...args], {
        cwd: REPO,
        env: { ...env, MONGO_URI: uri, BACKUP_DIR: path.join(REPO, 'unused'), LOG_LEVEL: 'silent', SENTRY_DSN: '' },
    });
};

describe('db:orphans', () => {
    test('lists tasks whose member is gone, oldest first, and changes nothing', async () => {
        const db = client.db('orphans_some');
        const owner = new ObjectId();
        await db.collection('users').insertOne({ _id: owner, discordId: '1' });
        const [first, second] = [new ObjectId('000000000000000000000001'), new ObjectId('000000000000000000000002')];
        await db.collection('assignments').insertMany([
            { userId: owner, discordUserId: '1', status: 'PENDING', taskName: 'Kept' },
            { _id: second, userId: new ObjectId(), discordUserId: '2', status: 'LATE', taskName: '', taskType: 'skit' },
            { _id: first, userId: new ObjectId(), discordUserId: '3', status: 'PENDING', taskName: 'Named' },
            { _id: new ObjectId('000000000000000000000003'), userId: new ObjectId() },
        ]);
        const { stdout } = await findOrphans(server.getUri('orphans_some'));
        assert.equal(
            stdout,
            [
                '000000000000000000000001  3  PENDING  Named',
                '000000000000000000000002  2  LATE  skit',
                '000000000000000000000003  -  -  -',
                '3 task(s) without a member',
                '',
            ].join('\n'),
        );
        assert.equal(await db.collection('assignments').countDocuments(), 4);
    });

    test('says so when there are none', async () => {
        assert.equal((await findOrphans(server.getUri('orphans_none'))).stdout, '0 task(s) without a member\n');
    });

    test('refuses arguments with the usage line', async () => {
        await assert.rejects(findOrphans(server.getUri('orphans_none'), ['--fix']), (error) => {
            assert.equal(error.code, 1);
            assert.equal(error.stderr, 'Usage: npm run db:orphans (it takes no arguments)\n');
            return true;
        });
    });

    test('reports a failure while reading and exits 1', async (t) => {
        const { default: mongoose } = await import('mongoose');
        const { runOrphansCli } = await import('../../Utils/Migrations/orphans.ts');
        t.mock.method(mongoose, 'connect', async () => mongoose);
        const previous = process.env.MONGO_URI;
        process.env.MONGO_URI = server.getUri('orphans_never');
        t.after(() => {
            process.env.MONGO_URI = previous;
        });
        const errors = [];
        const code = await runOrphansCli([], {
            print: () => assert.fail('nothing to print'),
            error: (line) => errors.push(line),
        });
        assert.equal(code, 1);
        assert.match(errors.join(' '), /^TypeError: /);
    });
});
