import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { captureLogs } from '../support/logs.js';
import { startDatabase } from '../support/database.js';

let database;
let requireMigrations;
let ALL;

before(async () => {
    database = await startDatabase('sekai_startup_check');
    ({ requireMigrations } = await import('../../DB/db.js'));
    ALL = (await import('../../DB/Migrations/index.ts')).MIGRATIONS.map(({ id }) => id);
});

after(async () => {
    await database.stop();
});

describe('start-up migration check', () => {
    test('stays quiet when every migration is applied', async (t) => {
        const logs = captureLogs(t);
        const exit = t.mock.method(process, 'exit', () => {});
        assert.equal(await requireMigrations(mongoose.connection.db), true);
        assert.deepEqual(logs.lines, []);
        assert.equal(exit.mock.callCount(), 0);
    });

    test('exits with the missing ids when the database is behind the code', async (t) => {
        const logs = captureLogs(t);
        const exit = t.mock.method(process, 'exit', () => {});
        assert.equal(await requireMigrations(mongoose.connection.client.db('startup_behind')), false);
        assert.deepEqual(
            logs.lines.map(({ level, event, ids, msg }) => [level, event, ids, msg]),
            [['fatal', 'db.migrations_pending', ALL, 'Run npm run migrate -- up before starting']],
        );
        assert.deepEqual(
            exit.mock.calls.map(({ arguments: args }) => args),
            [[1]],
        );
    });

    test('only warns when the database is ahead of the code', async (t) => {
        const logs = captureLogs(t);
        const exit = t.mock.method(process, 'exit', () => {});
        assert.equal(await requireMigrations(mongoose.connection.db, []), true);
        assert.deepEqual(
            logs.lines.map(({ level, event, ids }) => [level, event, ids]),
            [['warn', 'db.migrations_unknown', ALL]],
        );
        assert.equal(exit.mock.callCount(), 0);
    });
});
