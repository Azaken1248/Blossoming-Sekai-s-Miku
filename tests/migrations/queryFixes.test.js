import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { startDatabase } from '../support/database.js';

let database;
let baseline;
let freeMembers;
let readIndexes;
let searchGrams;
let MigrationCheckError;
let searchGramsOf;

before(async () => {
    database = await startDatabase('sekai_query_fixes');
    ({ default: baseline } = await import('../../DB/Migrations/0001-baseline.ts'));
    ({ default: freeMembers } = await import('../../DB/Migrations/0007-free-members-index.ts'));
    ({ default: readIndexes } = await import('../../DB/Migrations/0008-read-indexes.ts'));
    ({ default: searchGrams } = await import('../../DB/Migrations/0009-member-search-grams.ts'));
    ({ MigrationCheckError } = await import('../../DB/Migrations/checks.ts'));
    ({ searchGramsOf } = await import('../../Utils/domain/search.ts'));
});

after(() => database.stop());

let fresh = 0;
const emptyDatabase = async () => {
    fresh += 1;
    const db = mongoose.connection.client.db(`query_fixes_${String(fresh)}`);
    await baseline.up({ db });
    await freeMembers.up({ db });
    return { db };
};

const rejectsCheck = (promise) =>
    assert.rejects(promise, (error) => {
        assert.ok(error instanceof MigrationCheckError);
        return true;
    });

const indexes = async ({ db }, collection) =>
    (await db.collection(collection).listIndexes().toArray()).map(({ name }) => name);

describe('0008-read-indexes', () => {
    test('adds the tie-broken strikes, member history and audit indexes in place of the old ones, and back', async () => {
        const context = await emptyDatabase();
        await readIndexes.up(context);
        await readIndexes.verify(context, 'up');
        assert.ok((await indexes(context, 'users')).includes('strikes_-1__id_1'));
        assert.ok(!(await indexes(context, 'users')).includes('strikes_-1'));
        assert.ok((await indexes(context, 'assignments')).includes('discordUserId_1_assignedAt_-1__id_1'));
        assert.ok((await indexes(context, 'auditevents')).includes('target.discordId_1_at_-1__id_1'));
        assert.ok(!(await indexes(context, 'auditevents')).includes('target.discordId_1_at_-1'));
        await rejectsCheck(readIndexes.verify(context, 'down'));
        await readIndexes.down(context);
        await readIndexes.verify(context, 'down');
        assert.ok((await indexes(context, 'users')).includes('strikes_-1'));
        assert.ok(!(await indexes(context, 'assignments')).includes('discordUserId_1_assignedAt_-1__id_1'));
        await rejectsCheck(readIndexes.verify(context, 'up'));
    });
});

describe('0009-member-search-grams', () => {
    test('stores search pieces for every member in batches, and down removes them', async () => {
        const context = await emptyDatabase();
        const users = context.db.collection('users');
        await users.insertMany(
            Array.from({ length: 1_001 }, (_unused, index) => ({
                discordId: String(1_000 + index),
                username: index === 0 ? 'Hatsune Miku' : `member${String(index)}`,
            })),
        );
        await users.insertOne({ discordId: '9', username: null });
        await rejectsCheck(searchGrams.verify(context, 'up'));
        await searchGrams.up(context);
        await searchGrams.verify(context, 'up');
        assert.deepEqual(
            (await users.findOne({ discordId: '1000' })).searchGrams,
            searchGramsOf('1000', 'Hatsune Miku'),
        );
        assert.deepEqual((await users.findOne({ discordId: '9' })).searchGrams, ['^9']);
        assert.equal(await users.countDocuments({ searchGrams: { $exists: false } }), 0);
        assert.ok((await indexes(context, 'users')).includes('searchGrams_1'));
        await rejectsCheck(searchGrams.verify(context, 'down'));
        await searchGrams.down(context);
        await searchGrams.verify(context, 'down');
        assert.equal(await users.countDocuments({ searchGrams: { $exists: true } }), 0);
        assert.ok(!(await indexes(context, 'users')).includes('searchGrams_1'));
        await rejectsCheck(searchGrams.verify(context, 'up'));
    });

    test('an empty members collection needs no writes', async () => {
        const context = await emptyDatabase();
        await searchGrams.up(context);
        await searchGrams.verify(context, 'up');
        await searchGrams.down(context);
        await searchGrams.verify(context, 'down');
    });
});
