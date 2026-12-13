import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose, { Types } from 'mongoose';
import { startDatabase } from '../support/database.js';

const DAY = 86_400_000;
const NEW = new Date('2026-12-01T00:00:00.000Z');
const OLD = new Date('2026-11-01T00:00:00.000Z');

let database;
let baseline;
let step;
let RULES;
let MigrationCheckError;

before(async () => {
    database = await startDatabase('sekai_write_validation');
    ({ default: baseline } = await import('../../DB/Migrations/0001-baseline.ts'));
    ({ default: step, RULES } = await import('../../DB/Migrations/0012-write-validation.ts'));
    ({ MigrationCheckError } = await import('../../DB/Migrations/checks.ts'));
});

after(async () => {
    await database.stop();
});

let fresh = 0;
const emptyDatabase = async ({ withCollections = true } = {}) => {
    fresh += 1;
    const db = mongoose.connection.client.db(`write_validation_${String(fresh)}`);
    if (withCollections) await baseline.up({ db });
    return { db };
};

const task = (fields = {}) => ({
    _id: new Types.ObjectId(),
    userId: new Types.ObjectId(),
    discordUserId: '100000000000000001',
    roleCategoryId: '100000000000000010',
    roleName: 'VA',
    taskType: 'skit',
    status: 'PENDING',
    assignedAt: NEW,
    deadline: new Date(NEW.getTime() + 14 * DAY),
    pausedAt: null,
    durationMs: 14 * DAY,
    extensionCount: 0,
    firstReminderSent: false,
    finalReminderSent: false,
    createdAt: NEW,
    ...fields,
});

let members = 0;
const member = (fields = {}) => ({
    _id: new Types.ObjectId(),
    discordId: String(100000000000000000n + BigInt((members += 1))),
    username: 'miku',
    strikes: 0,
    isOnHiatus: false,
    isDeboarded: false,
    profileVisibility: 'private',
    roles: ['100000000000000010'],
    ...fields,
});

const rulesOn = async (db, name) => (await db.listCollections({ name }).toArray())[0]?.options?.validator;

const refused = (promise) =>
    assert.rejects(promise, (error) => {
        assert.equal(error.code, 121);
        return true;
    });

const rejectsCheck = (promise) =>
    assert.rejects(promise, (error) => {
        assert.ok(error instanceof MigrationCheckError);
        return true;
    });

describe('0012-write-validation', () => {
    test('fills the defaults the app already reads, then adds the rules', async () => {
        const context = await emptyDatabase();
        const { db } = context;
        const old = task({ status: 'COMPLETED', createdAt: OLD, deadline: OLD });
        delete old.extensionCount;
        delete old.firstReminderSent;
        delete old.finalReminderSent;
        const { strikes, isOnHiatus, isDeboarded, profileVisibility, ...quiet } = member();
        assert.deepEqual([strikes, isOnHiatus, isDeboarded, profileVisibility], [0, false, false, 'private']);
        await db.collection('assignments').insertOne(old);
        await db.collection('users').insertMany([quiet, member({ discordId: '2', profileVisibility: 'public' })]);
        await step.up(context);
        await step.verify(context, 'up');
        const done = await db.collection('assignments').findOne({ _id: old._id });
        assert.deepEqual([done.extensionCount, done.firstReminderSent, done.finalReminderSent], [0, false, false]);
        const filled = await db.collection('users').findOne({ _id: quiet._id });
        assert.deepEqual(
            [filled.strikes, filled.isOnHiatus, filled.isDeboarded, filled.profileVisibility],
            [0, false, false, 'private'],
        );
        assert.equal((await db.collection('users').findOne({ discordId: '2' })).profileVisibility, 'public');
        assert.deepEqual(await rulesOn(db, 'assignments'), RULES.assignments);
        assert.deepEqual(await rulesOn(db, 'users'), RULES.users);
    });

    test('lets good writes through and refuses ones that break the rules', async () => {
        const context = await emptyDatabase();
        const { db } = context;
        await step.up(context);
        const tasks = db.collection('assignments');
        const users = db.collection('users');
        await tasks.insertOne(task());
        await tasks.insertOne(task({ deadline: null, pausedAt: NEW }));
        await tasks.insertOne(task({ status: 'COMPLETED', completedAt: NEW }));
        await tasks.insertOne(task({ status: 'COMPLETED', createdAt: OLD }));
        await tasks.insertOne(task({ status: 'EXCUSED', lateNotice: true, lateStrikes: 1, customExtension: null }));
        await users.insertOne(member());
        await users.insertOne(member({ username: null, deboardedAt: null, isDeboarded: true }));
        const bad = [
            { userId: 'x' },
            { discordUserId: '' },
            { roleName: 7 },
            { status: 'DONE' },
            { durationMs: 0 },
            { extensionCount: 3 },
            { firstReminderSent: 'no' },
            { deadline: null },
            { pausedAt: NEW },
            { status: 'LATE', pausedAt: NEW },
            { status: 'COMPLETED' },
            { status: 'COMPLETED', completedAt: 'today' },
        ];
        for (const fields of bad) await refused(tasks.insertOne(task(fields)));
        for (const fields of [{ discordId: '' }, { strikes: 4 }, { isDeboarded: null }, { profileVisibility: 'x' }]) {
            await refused(users.insertOne(member(fields)));
        }
        await refused(users.insertOne({ discordId: '9', strikes: 0, isOnHiatus: false, isDeboarded: false }));
        const stored = await tasks.findOne({ status: 'PENDING', pausedAt: null });
        await refused(tasks.updateOne({ _id: stored._id }, { $set: { pausedAt: NEW } }));
    });

    test('changes nothing and stops before adding the rules when a row would break them', async () => {
        const context = await emptyDatabase();
        const { db } = context;
        await db.collection('assignments').insertOne(task({ status: 'COMPLETED', createdAt: NEW }));
        await rejectsCheck(step.up(context));
        assert.equal(await rulesOn(db, 'assignments'), undefined);
        await db.collection('users').insertOne(member({ strikes: 9 }));
        await db.collection('assignments').deleteMany({});
        await rejectsCheck(step.up(context));
        assert.equal(await rulesOn(db, 'users'), undefined);
    });

    test('down removes the rules, and verify catches either direction left half done', async () => {
        const context = await emptyDatabase();
        const { db } = context;
        await rejectsCheck(step.verify(context, 'up'));
        await step.up(context);
        await rejectsCheck(step.verify(context, 'down'));
        await step.down(context);
        await step.verify(context, 'down');
        assert.equal(await rulesOn(db, 'assignments'), undefined);
        await db.collection('assignments').insertOne({ status: 'anything' });
        await step.up(context).catch(() => {});
        await db.collection('assignments').deleteMany({});
        await step.up(context);
        await db.command({ collMod: 'users', validator: {}, validationLevel: 'off' });
        await rejectsCheck(step.verify(context, 'up'));
    });

    test('creates the collections with their rules on an empty database, and down skips missing ones', async () => {
        const context = await emptyDatabase({ withCollections: false });
        await step.down(context);
        await step.verify(context, 'down');
        await step.up(context);
        await step.verify(context, 'up');
        assert.deepEqual(await rulesOn(context.db, 'users'), RULES.users);
    });

    test('verify finds rows that break the rules even when the rules are in place', async () => {
        const context = await emptyDatabase();
        const { db } = context;
        await step.up(context);
        await db.command({ collMod: 'assignments', validationLevel: 'off' });
        await db.collection('assignments').insertOne({ status: 'odd' });
        await db.command({ collMod: 'assignments', validationLevel: 'strict' });
        await rejectsCheck(step.verify(context, 'up'));
    });
});
