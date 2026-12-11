import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { searchGramsOf } from '../../Utils/domain/search.ts';
import { useMigrationSteps } from './stepSupport.js';

const { steps, emptyDatabase, rejectsCheck, indexesOf } = useMigrationSteps('sekai_search_steps');

describe('0009-member-search-grams', () => {
    test('stores search pieces for every member in batches, and down removes them', async () => {
        const context = await emptyDatabase();
        await steps['0007-free-members-index'].up(context);
        const users = context.db.collection('users');
        await users.insertMany(
            Array.from({ length: 1_001 }, (_unused, index) => ({
                discordId: String(1_000 + index),
                username: index === 0 ? 'Hatsune Miku' : `member${String(index)}`,
            })),
        );
        await users.insertOne({ discordId: '9', username: null });
        await rejectsCheck(steps['0009-member-search-grams'].verify(context, 'up'));
        await steps['0009-member-search-grams'].up(context);
        await steps['0009-member-search-grams'].verify(context, 'up');
        assert.deepEqual(
            (await users.findOne({ discordId: '1000' })).searchGrams,
            searchGramsOf('1000', 'Hatsune Miku'),
        );
        assert.deepEqual((await users.findOne({ discordId: '9' })).searchGrams, ['^9']);
        assert.equal(await users.countDocuments({ searchGrams: { $exists: false } }), 0);
        assert.ok((await indexesOf(context, 'users')).includes('searchGrams_1_joinedAt_-1__id_1'));
        await rejectsCheck(steps['0009-member-search-grams'].verify(context, 'down'));
        await steps['0009-member-search-grams'].down(context);
        await steps['0009-member-search-grams'].verify(context, 'down');
        assert.equal(await users.countDocuments({ searchGrams: { $exists: true } }), 0);
        assert.ok(!(await indexesOf(context, 'users')).includes('searchGrams_1_joinedAt_-1__id_1'));
        await rejectsCheck(steps['0009-member-search-grams'].verify(context, 'up'));
    });

    test('an empty members collection needs no writes', async () => {
        const context = await emptyDatabase();
        await steps['0007-free-members-index'].up(context);
        await steps['0009-member-search-grams'].up(context);
        await steps['0009-member-search-grams'].verify(context, 'up');
        await steps['0009-member-search-grams'].down(context);
        await steps['0009-member-search-grams'].verify(context, 'down');
    });
});

describe('0010-display-name-grams', () => {
    test('stores pieces for every Discord display name in batches, and down removes them', async () => {
        const context = await emptyDatabase();
        await steps['0009-member-search-grams'].up(context);
        const users = context.db.collection('users');
        await users.insertMany(
            Array.from({ length: 1_001 }, (_unused, index) => ({
                discordId: String(1_000 + index),
                discord: { displayName: index === 0 ? 'Reese' : `Member ${String(index)}` },
            })),
        );
        await users.insertMany([{ discordId: '8' }, { discordId: '9', discord: { displayName: null } }]);
        const step = steps['0010-display-name-grams'];
        await rejectsCheck(step.verify(context, 'up'));
        await step.up(context);
        await step.verify(context, 'up');
        assert.deepEqual((await users.findOne({ discordId: '1000' })).displayNameGrams, searchGramsOf('Reese'));
        assert.equal(await users.countDocuments({ displayNameGrams: { $exists: true } }), 1_001);
        assert.ok((await indexesOf(context, 'users')).includes('displayNameGrams_1_joinedAt_-1__id_1'));
        await rejectsCheck(step.verify(context, 'down'));
        await step.down(context);
        await step.verify(context, 'down');
        assert.equal(await users.countDocuments({ displayNameGrams: { $exists: true } }), 0);
        assert.ok(!(await indexesOf(context, 'users')).includes('displayNameGrams_1_joinedAt_-1__id_1'));
        await users.updateOne({ discordId: '8' }, { $set: { displayNameGrams: [] } });
        await rejectsCheck(step.verify(context, 'down'));
    });

    test('an empty members collection needs no writes', async () => {
        const context = await emptyDatabase();
        await steps['0009-member-search-grams'].up(context);
        await steps['0010-display-name-grams'].up(context);
        await steps['0010-display-name-grams'].verify(context, 'up');
    });
});

describe('0011-discord-name-grams', () => {
    const withOldPieces = async () => {
        const context = await emptyDatabase();
        await steps['0010-display-name-grams'].up(context);
        const users = context.db.collection('users');
        await users.insertMany(
            Array.from({ length: 1_001 }, (_unused, index) => ({
                discordId: String(1_000 + index),
                discord: { displayName: index === 0 ? 'Reese' : `Member ${String(index)}` },
            })),
        );
        await users.insertMany([{ discordId: '8' }, { discordId: '9', discord: { displayName: null } }]);
        await steps['0010-display-name-grams'].up(context);
        return { context, users };
    };

    test('moves display name pieces to every Discord name in batches, and down moves them back', async () => {
        const { context, users } = await withOldPieces();
        const step = steps['0011-discord-name-grams'];
        await rejectsCheck(step.verify(context, 'up'));
        await step.up(context);
        await step.verify(context, 'up');
        const reese = await users.findOne({ discordId: '1000' });
        assert.deepEqual(reese.discordNameGrams, searchGramsOf('Reese'));
        assert.deepEqual(reese.discord.names, ['Reese']);
        assert.equal(await users.countDocuments({ discordNameGrams: { $exists: true } }), 1_001);
        assert.equal(await users.countDocuments({ displayNameGrams: { $exists: true } }), 0);
        const names = await indexesOf(context, 'users');
        assert.ok(names.includes('discordNameGrams_1_joinedAt_-1__id_1'));
        assert.ok(!names.includes('displayNameGrams_1_joinedAt_-1__id_1'));
        await rejectsCheck(step.verify(context, 'down'));
        await step.down(context);
        await step.verify(context, 'down');
        assert.deepEqual((await users.findOne({ discordId: '1000' })).displayNameGrams, searchGramsOf('Reese'));
        assert.equal(await users.countDocuments({ discordNameGrams: { $exists: true } }), 0);
        assert.equal(await users.countDocuments({ 'discord.names': { $exists: true } }), 0);
        const restored = await indexesOf(context, 'users');
        assert.ok(restored.includes('displayNameGrams_1_joinedAt_-1__id_1'));
        assert.ok(!restored.includes('discordNameGrams_1_joinedAt_-1__id_1'));
        await rejectsCheck(step.verify(context, 'up'));
    });

    test('each check notices a field the step should have changed', async () => {
        const { context, users } = await withOldPieces();
        const step = steps['0011-discord-name-grams'];
        await step.up(context);
        await users.updateOne({ discordId: '1000' }, { $unset: { 'discord.names': '' } });
        await rejectsCheck(step.verify(context, 'up'));
        await users.updateOne({ discordId: '1000' }, { $set: { 'discord.names': ['Reese'], displayNameGrams: [] } });
        await rejectsCheck(step.verify(context, 'up'));
        await step.down(context);
        await users.updateOne({ discordId: '8' }, { $set: { 'discord.names': [] } });
        await rejectsCheck(step.verify(context, 'down'));
        await users.updateOne({ discordId: '8' }, { $unset: { discord: '' } });
        await users.updateOne({ discordId: '1000' }, { $unset: { displayNameGrams: '' } });
        await rejectsCheck(step.verify(context, 'down'));
    });

    test('runs on a database that never had the old index', async () => {
        const context = await emptyDatabase();
        await steps['0011-discord-name-grams'].up(context);
        await steps['0011-discord-name-grams'].verify(context, 'up');
        await steps['0011-discord-name-grams'].down(context);
        await steps['0011-discord-name-grams'].verify(context, 'down');
    });
});
