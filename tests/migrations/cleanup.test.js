import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Types } from 'mongoose';
import { useMigrationSteps } from './stepSupport.js';

const { steps, emptyDatabase, roundTrip, rejectsCheck, indexesOf } = useMigrationSteps('sekai_cleanup');

const names = async ({ db }) => (await db.collection('assignments').listIndexes().toArray()).map(({ name }) => name);

describe('0002-drop-member-task-list', () => {
    test('removes the lists, and down rebuilds them from the tasks', async () => {
        const context = await emptyDatabase();
        const users = context.db.collection('users');
        const tasks = context.db.collection('assignments');
        const [owner, empty] = [new Types.ObjectId(), new Types.ObjectId()];
        const taskIds = [new Types.ObjectId(), new Types.ObjectId()];
        await users.insertMany([
            { _id: owner, discordId: '1', assignments: [taskIds[0]] },
            { _id: empty, discordId: '2', assignments: [] },
            { discordId: '3' },
        ]);
        await tasks.insertMany(taskIds.map((_id) => ({ _id, userId: owner, discordUserId: '1' })));
        await tasks.insertOne({ userId: new Types.ObjectId(), discordUserId: 'gone' });
        await steps['0002-drop-member-task-list'].up(context);
        await steps['0002-drop-member-task-list'].verify(context, 'up');
        assert.equal(await users.countDocuments({ assignments: { $exists: true } }), 0);
        await steps['0002-drop-member-task-list'].down(context);
        await steps['0002-drop-member-task-list'].verify(context, 'down');
        const rebuilt = await users.findOne({ _id: owner });
        assert.deepEqual(rebuilt.assignments.map(String).sort(), taskIds.map(String).sort());
        assert.deepEqual((await users.findOne({ _id: empty })).assignments, []);
    });

    test('verify fails on a list left behind, or a task missing from the lists', async () => {
        const context = await emptyDatabase();
        const users = context.db.collection('users');
        await users.insertOne({ discordId: '1', assignments: [] });
        await rejectsCheck(steps['0002-drop-member-task-list'].verify(context, 'up'));
        const owner = await users.findOne({});
        await context.db.collection('assignments').insertOne({ userId: owner._id, discordUserId: '1' });
        await rejectsCheck(steps['0002-drop-member-task-list'].verify(context, 'down'));
    });

    test('an empty database passes both ways', async () => {
        await roundTrip(steps['0002-drop-member-task-list'], await emptyDatabase());
    });
});

describe('0003-task-source-id', () => {
    test('adds a unique index that only covers tasks with a source, and down removes it', async () => {
        const context = await emptyDatabase();
        const tasks = context.db.collection('assignments');
        await steps['0003-task-source-id'].up(context);
        await steps['0003-task-source-id'].verify(context, 'up');
        await tasks.insertMany([{ title: 'a' }, { title: 'b' }, { sourceId: 'discord:1' }]);
        await assert.rejects(tasks.insertOne({ sourceId: 'discord:1' }), { code: 11000 });
        await rejectsCheck(steps['0003-task-source-id'].verify(context, 'down'));
        await steps['0003-task-source-id'].down(context);
        await steps['0003-task-source-id'].verify(context, 'down');
        await rejectsCheck(steps['0003-task-source-id'].verify(context, 'up'));
    });
});

describe('0004-extended-from-count', () => {
    test('moves the flag into the count, and down puts it back', async () => {
        const context = await emptyDatabase();
        const tasks = context.db.collection('assignments');
        await tasks.insertMany([
            { _id: 'flag-only', hasExtended: true },
            { _id: 'flag-zero', hasExtended: true, extensionCount: 0 },
            { _id: 'both', hasExtended: true, extensionCount: 2 },
            { _id: 'count-only', hasExtended: false, extensionCount: 1 },
            { _id: 'neither', hasExtended: false },
            { _id: 'bare' },
        ]);
        await steps['0004-extended-from-count'].up(context);
        await steps['0004-extended-from-count'].verify(context, 'up');
        const counts = Object.fromEntries(
            (await tasks.find({}).toArray()).map(({ _id, extensionCount, hasExtended }) => {
                assert.equal(hasExtended, undefined);
                return [_id, extensionCount ?? null];
            }),
        );
        assert.deepEqual(counts, {
            'flag-only': 1,
            'flag-zero': 1,
            both: 2,
            'count-only': 1,
            neither: null,
            bare: null,
        });
        await steps['0004-extended-from-count'].down(context);
        await steps['0004-extended-from-count'].verify(context, 'down');
        const flags = Object.fromEntries(
            (await tasks.find({}).toArray()).map(({ _id, hasExtended }) => [_id, hasExtended]),
        );
        assert.deepEqual(flags, {
            'flag-only': true,
            'flag-zero': true,
            both: true,
            'count-only': true,
            neither: false,
            bare: false,
        });
    });

    test('verify fails while a flag is left, or missing after down', async () => {
        const context = await emptyDatabase();
        await context.db.collection('assignments').insertOne({ hasExtended: false });
        await rejectsCheck(steps['0004-extended-from-count'].verify(context, 'up'));
        await context.db.collection('assignments').insertOne({ extensionCount: 1 });
        await rejectsCheck(steps['0004-extended-from-count'].verify(context, 'down'));
    });
});

describe('0005-timestamps', () => {
    test('stamps from the join or assign date, else the id, and keeps existing stamps', async () => {
        const context = await emptyDatabase();
        const users = context.db.collection('users');
        const tasks = context.db.collection('assignments');
        const joined = new Date('2025-01-02T00:00:00Z');
        const assigned = new Date('2025-03-04T00:00:00Z');
        const kept = new Date('2026-05-06T00:00:00Z');
        const bareId = new Types.ObjectId();
        await users.insertMany([
            { _id: 'joined', discordId: '1', joinedAt: joined },
            { _id: bareId, discordId: '2' },
            { _id: 'stamped', discordId: '3', joinedAt: joined, createdAt: kept, updatedAt: kept },
        ]);
        await tasks.insertOne({ _id: 'assigned', assignedAt: assigned });
        await steps['0005-timestamps'].up(context);
        await steps['0005-timestamps'].verify(context, 'up');
        const joinedRow = await users.findOne({ _id: 'joined' });
        assert.deepEqual([joinedRow.createdAt, joinedRow.updatedAt], [joined, joined]);
        assert.deepEqual((await users.findOne({ _id: bareId })).createdAt, bareId.getTimestamp());
        const stamped = await users.findOne({ _id: 'stamped' });
        assert.deepEqual([stamped.createdAt, stamped.updatedAt], [kept, kept]);
        assert.deepEqual((await tasks.findOne({ _id: 'assigned' })).createdAt, assigned);
        await steps['0005-timestamps'].down(context);
        await steps['0005-timestamps'].verify(context, 'down');
        assert.equal(await users.countDocuments({ createdAt: { $exists: true } }), 0);
    });

    test('verify fails on missing or leftover stamps', async () => {
        const context = await emptyDatabase();
        await context.db.collection('assignments').insertOne({ createdAt: new Date() });
        await rejectsCheck(steps['0005-timestamps'].verify(context, 'up'));
        await rejectsCheck(steps['0005-timestamps'].verify(context, 'down'));
    });
});

describe('0006-deboarded-names', () => {
    test('renames both fields and down renames them back', async () => {
        const context = await emptyDatabase();
        const users = context.db.collection('users');
        const at = new Date('2026-01-01T00:00:00Z');
        await users.insertMany([
            { _id: 'both', discordId: '1', deboarded_at: at, deboarded_statusMessage: 'bye' },
            { _id: 'message', discordId: '2', deboarded_statusMessage: 'hi' },
            { _id: 'neither', discordId: '3' },
        ]);
        await steps['0006-deboarded-names'].up(context);
        await steps['0006-deboarded-names'].verify(context, 'up');
        assert.deepEqual(await users.findOne({ _id: 'both' }), {
            _id: 'both',
            discordId: '1',
            deboardedAt: at,
            deboardedMessage: 'bye',
        });
        assert.deepEqual(await users.findOne({ _id: 'message' }), {
            _id: 'message',
            discordId: '2',
            deboardedMessage: 'hi',
        });
        await rejectsCheck(steps['0006-deboarded-names'].verify(context, 'down'));
        await steps['0006-deboarded-names'].down(context);
        await steps['0006-deboarded-names'].verify(context, 'down');
        assert.deepEqual(await users.findOne({ _id: 'both' }), {
            _id: 'both',
            discordId: '1',
            deboarded_at: at,
            deboarded_statusMessage: 'bye',
        });
        await rejectsCheck(steps['0006-deboarded-names'].verify(context, 'up'));
    });
});

describe('0007-free-members-index', () => {
    test('swaps the member status index for one sorted by latest completion, and back', async () => {
        const context = await emptyDatabase();
        await steps['0007-free-members-index'].up(context);
        await steps['0007-free-members-index'].verify(context, 'up');
        const after = await names(context);
        assert.ok(after.includes('discordUserId_1_status_1_completedAt_-1_deadline_-1'));
        assert.ok(!after.includes('discordUserId_1_status_1'));
        await rejectsCheck(steps['0007-free-members-index'].verify(context, 'down'));
        await steps['0007-free-members-index'].down(context);
        await steps['0007-free-members-index'].verify(context, 'down');
        assert.ok((await names(context)).includes('discordUserId_1_status_1'));
        await rejectsCheck(steps['0007-free-members-index'].verify(context, 'up'));
    });
});

describe('0008-read-indexes', () => {
    test('adds the tie-broken strikes, member history and audit indexes in place of the old ones, and back', async () => {
        const context = await emptyDatabase();
        await steps['0007-free-members-index'].up(context);
        await steps['0008-read-indexes'].up(context);
        await steps['0008-read-indexes'].verify(context, 'up');
        assert.ok((await indexesOf(context, 'users')).includes('strikes_-1__id_1'));
        assert.ok(!(await indexesOf(context, 'users')).includes('strikes_-1'));
        assert.ok((await indexesOf(context, 'assignments')).includes('discordUserId_1_assignedAt_-1__id_1'));
        assert.ok((await indexesOf(context, 'auditevents')).includes('target.discordId_1_at_-1__id_1'));
        assert.ok(!(await indexesOf(context, 'auditevents')).includes('target.discordId_1_at_-1'));
        await rejectsCheck(steps['0008-read-indexes'].verify(context, 'down'));
        await steps['0008-read-indexes'].down(context);
        await steps['0008-read-indexes'].verify(context, 'down');
        assert.ok((await indexesOf(context, 'users')).includes('strikes_-1'));
        assert.ok(!(await indexesOf(context, 'assignments')).includes('discordUserId_1_assignedAt_-1__id_1'));
        await rejectsCheck(steps['0008-read-indexes'].verify(context, 'up'));
    });
});

describe('the full chain', () => {
    test('every migration runs up, down and up again on the same data', async () => {
        const context = await emptyDatabase();
        await context.db.collection('users').insertOne({ discordId: '9', joinedAt: new Date(), deboarded_at: null });
        const ordered = Object.values(steps);
        for (const migration of ordered) await roundTrip(migration, context);
        for (const migration of ordered) {
            await migration.up(context);
            await migration.verify(context, 'up');
        }
    });
});
