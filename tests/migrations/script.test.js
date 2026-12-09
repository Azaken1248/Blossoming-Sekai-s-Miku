import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const run = promisify(execFile);
const REPO = path.resolve(import.meta.dirname, '..', '..');
const SCRIPT = path.join(REPO, 'scripts', 'migrate.js');

let server;
let workDir;

before(async () => {
    server = await MongoMemoryReplSet.create({
        replSet: { count: 1, storageEngine: 'wiredTiger' },
        instanceOpts: [{ launchTimeout: 60_000 }],
    });
    workDir = await mkdtemp(path.join(tmpdir(), 'sekai-migrate-'));
});

after(async () => {
    await server.stop();
    await rm(workDir, { recursive: true, force: true });
});

const envFor = (extra) => {
    const { MONGO_URI, BACKUP_DIR, BACKUP_COPY_DIR, MIRROR_URI, LOCAL_MONGO_URI, ...env } = process.env;
    return { ...env, LOG_LEVEL: 'silent', SENTRY_DSN: '', ...extra };
};

const migrate = (args, extra) => run(process.execPath, [SCRIPT, ...args], { cwd: workDir, env: envFor(extra) });

describe('migrate script', () => {
    test('status, up, status, up again and down on a fresh database', async () => {
        const backups = path.join(workDir, 'backups');
        const env = { MONGO_URI: server.getUri('migrate_script'), BACKUP_DIR: backups };
        assert.equal((await migrate(['status'], env)).stdout, 'pending  0001-baseline\n1 pending\n');
        const applied = await migrate(['up'], env);
        assert.match(applied.stdout, /^Applied 0001-baseline \(backup sekai-\d{8}T\d{6}Z\)\n$/);
        assert.equal((await readdir(backups)).length, 1);
        const status = (await migrate(['status'], env)).stdout;
        assert.match(status, /^applied {2}0001-baseline {2}\S+ {2}backup sekai-\S+\nUp to date\n$/);
        assert.equal((await migrate(['up'], env)).stdout, 'Nothing to apply\n');
        assert.match((await migrate(['down'], env)).stdout, /^Reverted 0001-baseline \(backup sekai-\S+\)\n$/);
    });

    test('exits 1 and explains a wrong command', async () => {
        const env = { MONGO_URI: server.getUri('migrate_usage'), BACKUP_DIR: path.join(workDir, 'unused') };
        await assert.rejects(migrate(['sideways'], env), (error) => {
            assert.equal(error.code, 1);
            assert.match(error.stderr, /^MigrateUsageError: Give one command\. Usage: npm run migrate -- /);
            return true;
        });
    });

    test('exits 1 before connecting when BACKUP_DIR is missing', async () => {
        await assert.rejects(
            migrate(['up'], { MONGO_URI: server.getUri('migrate_config'), LOG_LEVEL: 'info' }),
            (error) => {
                const line = JSON.parse(error.stdout.trim().split('\n')[0]);
                assert.equal(error.code, 1);
                assert.deepEqual(
                    [line.event, line.service, line.problems],
                    ['config.invalid', 'migrate', ['BACKUP_DIR: must be set']],
                );
                return true;
            },
        );
    });
});
