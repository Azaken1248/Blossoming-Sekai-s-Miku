import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createBudget, killRunning } from '../../tools/scale/budget.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe('stopping the scale queries of one database', () => {
    test('kills only the operations running in that database', async () => {
        const commands = [];
        const admin = {
            command: async (command) => {
                commands.push(command);
                return {
                    inprog: [{ opid: 1, ns: 'sekai_scale.users' }, { opid: 2, ns: 'sekai.users' }, { opid: 3 }],
                };
            },
        };
        assert.equal(await killRunning(admin, 'sekai_scale'), 1);
        assert.deepEqual(commands.slice(1), [{ killOp: 1, op: 1 }]);
    });
});

describe('the read budget', () => {
    const quietAdmin = { command: async () => ({ inprog: [] }) };

    test('passes through answers and errors that come within the budget', async () => {
        const guard = createBudget({ admin: quietAdmin, database: 'sekai_scale', budgetMs: 1000 });
        assert.equal(await guard(async () => 'answer'), 'answer');
        await assert.rejects(
            guard(() => Promise.reject(new Error('bad query'))),
            /^Error: bad query$/,
        );
    });

    test('keeps stopping the query once it runs over, and names the budget', async () => {
        let stop;
        let kills = 0;
        const admin = {
            command: async (command) => {
                if (!command.killOp) return { inprog: [{ opid: 9, ns: 'sekai_scale.assignments' }] };
                kills += 1;
                if (kills === 2) {
                    stop(new Error('operation was interrupted'));
                    await wait(20);
                }
                return { ok: 1 };
            },
        };
        const guard = createBudget({ admin, database: 'sekai_scale', budgetMs: 10, pollMs: 10 });
        const error = await guard(
            () =>
                new Promise((_, reject) => {
                    stop = reject;
                }),
        ).catch((caught) => caught);
        assert.equal(error.message, 'over the 0 s budget, so the query was stopped');
        assert.equal(error.cause.message, 'operation was interrupted');
        await wait(50);
        assert.equal(kills, 2);
    });
});

describe('the read budget against MongoDB', () => {
    let server;
    let client;

    before(async () => {
        server = await MongoMemoryReplSet.create({
            replSet: { count: 1, storageEngine: 'wiredTiger' },
            instanceOpts: [{ launchTimeout: 60_000 }],
        });
        client = await MongoClient.connect(server.getUri());
        await client
            .db('sekai_scale_budget')
            .collection('users')
            .insertMany([{ n: 1 }, { n: 2 }, { n: 3 }]);
    });

    after(async () => {
        await client.close();
        await server.stop();
    });

    test('stops a query that runs past its budget on the server', { timeout: 30_000 }, async () => {
        const db = client.db('sekai_scale_budget');
        const guard = createBudget({ admin: db.admin(), database: db.databaseName, budgetMs: 300, pollMs: 100 });
        const started = performance.now();
        await assert.rejects(
            guard(() => db.collection('users').find({ $where: 'sleep(3000) || true' }).toArray()),
            /over the 0 s budget/,
        );
        assert.ok(performance.now() - started < 3000);
        assert.equal(await guard(() => db.collection('users').countDocuments()), 3);
    });
});
