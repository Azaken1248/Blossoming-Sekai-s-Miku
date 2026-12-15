import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { hostname } from 'node:os';
import mongoose from 'mongoose';
import { startDatabase } from '../support/database.js';

let database;
let createMigrator;
let readState;
let errors;
let leases;
let counter = 0;

before(async () => {
    database = await startDatabase('sekai_migrator');
    const migrator = await import('../../Utils/Migrations/migrator.ts');
    ({ createMigrator, readState } = migrator);
    errors = migrator;
    const { createLeaseRepository } = await import('../../Utils/DBUtils/leases.ts');
    const { default: Lease } = await import('../../DB/Schemas/lease.ts');
    leases = createLeaseRepository({ leases: Lease });
});

after(async () => {
    await database.stop();
});

const freshDb = () => {
    counter += 1;
    return mongoose.connection.client.db(`migrator_${String(counter)}`);
};

const recording = () => {
    const calls = [];
    const make = (id, { failUp = false, failVerify = false } = {}) => ({
        id,
        description: `migration ${id}`,
        up: async ({ db }) => {
            calls.push(`${id} up`);
            if (failUp) throw new Error('up broke');
            await db.collection('marks').insertOne({ _id: id });
        },
        down: async ({ db }) => {
            calls.push(`${id} down`);
            await db.collection('marks').deleteOne({ _id: id });
        },
        verify: async ({ db }, direction) => {
            calls.push(`${id} verify ${direction}`);
            if (failVerify) throw new Error('count is off');
            const marked = await db.collection('marks').countDocuments({ _id: id });
            assert.equal(marked, direction === 'up' ? 1 : 0);
        },
    });
    return { calls, make };
};

const setup = (db, migrations, extra = {}) => {
    const backups = [];
    const lines = [];
    let tick = 1000;
    const migrator = createMigrator({
        db,
        migrations,
        lock: leases,
        backup: async () => {
            backups.push(`backup-${String(backups.length + 1)}`);
            return backups.at(-1);
        },
        log: { info: (fields, message) => lines.push([fields.event, message]) },
        owner: 'migrator-test',
        now: () => (tick += 5),
        ...extra,
    });
    return { migrator, backups, lines };
};

describe('migrator', () => {
    test('status lists every migration as pending on an empty database', async () => {
        const { make } = recording();
        const { migrator } = setup(freshDb(), [make('0001-a'), make('0002-b')]);
        assert.deepEqual(await migrator.status(), { applied: [], pending: ['0001-a', '0002-b'], unknown: [] });
    });

    test('up backs up once, applies in order, verifies each and records them', async () => {
        const db = freshDb();
        const { calls, make } = recording();
        const { migrator, backups, lines } = setup(db, [make('0001-a'), make('0002-b')]);
        assert.deepEqual(await migrator.up(), { backup: 'backup-1', ids: ['0001-a', '0002-b'] });
        assert.deepEqual(calls, ['0001-a up', '0001-a verify up', '0002-b up', '0002-b verify up']);
        assert.deepEqual(backups, ['backup-1']);
        const history = await db.collection('migrations').find().sort({ _id: 1 }).toArray();
        assert.deepEqual(
            history.map(({ _id, ms, backup }) => [_id, ms, backup]),
            [
                ['0001-a', 5, 'backup-1'],
                ['0002-b', 5, 'backup-1'],
            ],
        );
        assert.ok(history.every(({ appliedAt }) => appliedAt instanceof Date));
        assert.deepEqual(lines, [
            ['migrate.backup', 'Backup backup-1 taken'],
            ['migrate.start', 'Applying 0001-a'],
            ['migrate.applied', 'Applied 0001-a in 5 ms'],
            ['migrate.start', 'Applying 0002-b'],
            ['migrate.applied', 'Applied 0002-b in 5 ms'],
        ]);
        assert.deepEqual(await migrator.up(), { backup: null, ids: [] });
        assert.deepEqual(backups, ['backup-1']);
        assert.deepEqual((await migrator.status()).pending, []);
    });

    test('a failing step stops the run, records nothing for it and releases the lock', async () => {
        for (const [options, step, message] of [
            [{ failUp: true }, 'up', 'up broke'],
            [{ failVerify: true }, 'verify', 'count is off'],
        ]) {
            const db = freshDb();
            const { calls, make } = recording();
            const { migrator } = setup(db, [make('0001-a'), make('0002-b', options), make('0003-c')]);
            await assert.rejects(migrator.up(), (error) => {
                assert.ok(error instanceof errors.MigrationFailedError);
                assert.deepEqual([error.id, error.step, error.backup], ['0002-b', step, 'backup-1']);
                assert.equal(error.cause.message, message);
                assert.match(error.message, /0002-b failed during .+ Backup taken before the run: backup-1/);
                return true;
            });
            assert.ok(!calls.includes('0003-c up'));
            assert.deepEqual((await readState(db, [])).unknown, ['0001-a']);
            assert.equal(await leases.claim('migrations', 'someone-else', 1000), true);
            await leases.release('migrations', 'someone-else');
        }
    });

    test('refuses while another run holds the lock', async () => {
        const { make } = recording();
        const { migrator, backups } = setup(freshDb(), [make('0001-a')]);
        assert.equal(await leases.claim('migrations', 'other-run', 60_000), true);
        try {
            await assert.rejects(migrator.up(), errors.MigrationLockedError);
            await assert.rejects(migrator.down(), errors.MigrationLockedError);
        } finally {
            await leases.release('migrations', 'other-run');
        }
        assert.deepEqual(backups, []);
    });

    test('refuses to run when the database has migrations the code does not know', async () => {
        const db = freshDb();
        await db.collection('migrations').insertOne({ _id: '0009-newer', appliedAt: new Date(), ms: 1, backup: 'x' });
        const { make } = recording();
        const { migrator } = setup(db, [make('0001-a')]);
        assert.deepEqual((await migrator.status()).unknown, ['0009-newer']);
        await assert.rejects(migrator.up(), /The database has migrations this code does not know: 0009-newer/);
        await assert.rejects(migrator.down(), errors.UnknownMigrationsError);
    });

    test('refuses a pending migration older than one already applied', async () => {
        const db = freshDb();
        const { make } = recording();
        await setup(db, [make('0002-b')]).migrator.up();
        const { migrator } = setup(db, [make('0001-a'), make('0002-b')]);
        await assert.rejects(migrator.up(), /0001-a is pending but older than the applied 0002-b/);
    });

    test('down reverts the newest only, or back to a named migration', async () => {
        const db = freshDb();
        const { calls, make } = recording();
        const { migrator, backups, lines } = setup(db, [make('0001-a'), make('0002-b'), make('0003-c')]);
        assert.deepEqual(await migrator.down(), { backup: null, ids: [] });
        await migrator.up();
        calls.length = 0;
        lines.length = 0;
        assert.deepEqual(await migrator.down(), { backup: 'backup-2', ids: ['0003-c'] });
        assert.deepEqual(calls, ['0003-c down', '0003-c verify down']);
        assert.deepEqual(lines.at(-1), ['migrate.reverted', 'Reverted 0003-c in 5 ms']);
        assert.deepEqual((await migrator.status()).pending, ['0003-c']);
        await migrator.up();
        assert.deepEqual(await migrator.down('0001-a'), { backup: 'backup-4', ids: ['0003-c', '0002-b'] });
        assert.deepEqual(await migrator.down('0001-a'), { backup: null, ids: [] });
        await assert.rejects(migrator.down('0002-b'), /0002-b is not applied, so there is nothing to go back to/);
        assert.equal(backups.length, 4);
        assert.deepEqual(await db.collection('marks').distinct('_id'), ['0001-a']);
    });

    test('rejects a list with repeated or unordered ids', () => {
        const { make } = recording();
        for (const ids of [
            ['0002-b', '0001-a'],
            ['0001-a', '0001-a'],
        ]) {
            assert.throws(
                () =>
                    setup(
                        freshDb(),
                        ids.map((id) => make(id)),
                    ),
                /must be unique and in order: /,
            );
        }
    });

    test('gives every migrator its own lock owner, even in one process, and uses the real clock by default', async () => {
        const db = freshDb();
        const { make } = recording();
        const owners = [];
        const lock = {
            claim: async (_name, owner) => owners.push(owner) > 0,
            release: async () => {},
        };
        const { migrator } = setup(db, [make('0001-a')], { owner: undefined, now: undefined, lock });
        const { migrator: second } = setup(db, [make('0001-a')], { owner: undefined, now: undefined, lock });
        await migrator.up();
        await second.up();
        assert.ok(owners.every((owner) => owner.startsWith(`${hostname()}:${String(process.pid)}:`)));
        assert.notEqual(owners[0], owners[1]);
        const [{ ms, appliedAt }] = await db.collection('migrations').find().toArray();
        assert.ok(ms >= 0);
        assert.ok(Date.now() - appliedAt.getTime() < 60_000);
    });
});
