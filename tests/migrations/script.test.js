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
const IDS = [
    '0001-baseline',
    '0002-drop-member-task-list',
    '0003-task-source-id',
    '0004-extended-from-count',
    '0005-timestamps',
    '0006-deboarded-names',
    '0007-free-members-index',
    '0008-read-indexes',
    '0009-member-search-grams',
    '0010-discord-name-grams',
    '0011-task-pause-and-length',
    '0012-write-validation',
];
const PENDING = `${IDS.map((id) => `pending  ${id}\n`).join('')}12 pending\n`;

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
        assert.equal((await migrate(['status'], env)).stdout, PENDING);
        const applied = (await migrate(['up'], env)).stdout;
        assert.ok(applied.startsWith(`Applied ${IDS.join(', ')} (backup sekai-`));
        assert.equal((await readdir(backups)).length, 1);
        const status = (await migrate(['status'], env)).stdout.split('\n');
        assert.equal(status.length, IDS.length + 2);
        assert.match(status[0], /^applied {2}0001-baseline {2}\S+ {2}backup sekai-\S+$/);
        assert.equal(status.at(-2), 'Up to date');
        assert.equal((await migrate(['up'], env)).stdout, 'Nothing to apply\n');
        assert.match((await migrate(['down'], env)).stdout, /^Reverted 0012-write-validation \(backup sekai-\S+\)\n$/);
    });

    test('rehearses on another database of the same server without a backup', async () => {
        const backups = path.join(workDir, 'rehearsal-backups');
        const env = { MONGO_URI: server.getUri('migrate_live'), BACKUP_DIR: backups };
        const rehearse = (args) => migrate([...args, '--database', 'migrate_rehearsal'], env);
        const noBackup = '(backup none (rehearsal on migrate_rehearsal))';
        assert.equal((await rehearse(['status'])).stdout, PENDING);
        assert.equal((await rehearse(['up'])).stdout, `Applied ${IDS.join(', ')} ${noBackup}\n`);
        assert.equal(
            (await rehearse(['down', '--to', '0001-baseline'])).stdout,
            `Reverted ${IDS.slice(1).reverse().join(', ')} ${noBackup}\n`,
        );
        await rehearse(['up']);
        assert.equal((await migrate(['status'], env)).stdout, PENDING);
        await assert.rejects(readdir(backups), { code: 'ENOENT' });
        await assert.rejects(migrate(['up', '--database', 'sekai'], env), (error) => {
            assert.match(
                error.stderr,
                /^MigrateUsageError: --database only takes a rehearsal database, ending in _rehearsal/,
            );
            return true;
        });
    });

    test('connects as the migration user when MIGRATE_MONGO_URI is set', async () => {
        const env = {
            MONGO_URI: 'mongodb://127.0.0.1:9/migrate_split?serverSelectionTimeoutMS=500',
            MIGRATE_MONGO_URI: server.getUri('migrate_split'),
            BACKUP_DIR: path.join(workDir, 'split-backups'),
        };
        assert.equal((await migrate(['status'], env)).stdout, PENDING);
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
