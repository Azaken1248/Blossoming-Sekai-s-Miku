import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { startDatabase } from '../support/database.js';

let database;
let baseline;
let BASELINE;
let describeIndex;
let BaselineMismatchError;

before(async () => {
    database = await startDatabase('sekai_baseline');
    ({
        default: baseline,
        BASELINE,
        describeIndex,
        BaselineMismatchError,
    } = await import('../../DB/Migrations/0001-baseline.ts'));
});

after(async () => {
    await database.stop();
});

const indexesOf = async (db) => {
    const names = (await db.listCollections().toArray()).map(({ name }) => name).sort();
    const result = {};
    for (const name of names) {
        result[name] = (await db.collection(name).listIndexes().toArray())
            .filter(({ name: indexName }) => indexName !== '_id_')
            .map(describeIndex)
            .sort();
    }
    return result;
};

const expected = () =>
    Object.fromEntries(Object.entries(BASELINE).map(([name, indexes]) => [name, indexes.map(describeIndex).sort()]));

describe('0001-baseline', () => {
    test('builds every collection and index on an empty database, and does it again without change', async () => {
        const db = mongoose.connection.client.db('baseline_empty');
        await baseline.up({ db });
        await baseline.verify({ db }, 'up');
        assert.deepEqual(await indexesOf(db), expected());
        await baseline.up({ db });
        assert.deepEqual(await indexesOf(db), expected());
        const named = await db.collection('taskrequests').indexExists('one_pending_per_task');
        assert.equal(named, true);
    });

    test('fails on a conflicting index instead of replacing it', async () => {
        const db = mongoose.connection.client.db('baseline_conflict');
        await db.collection('users').createIndex({ discordId: 1 });
        await assert.rejects(baseline.up({ db }));
        const [index] = (await db.collection('users').listIndexes().toArray()).filter(({ key }) => key.discordId);
        assert.equal(index.unique, undefined);
    });

    test('verify names what is missing, and down changes nothing', async () => {
        const db = mongoose.connection.client.db('baseline_missing');
        await baseline.up({ db });
        await db.collection('users').dropIndex('strikes_-1');
        await assert.rejects(baseline.verify({ db }, 'up'), (error) => {
            assert.ok(error instanceof BaselineMismatchError);
            assert.deepEqual(error.missing, ['users [{"strikes":-1},null,null,null]']);
            return true;
        });
        await baseline.down({ db });
        await baseline.verify({ db }, 'down');
        assert.equal((await db.listCollections().toArray()).length, Object.keys(BASELINE).length);
    });

    test('the migrations build exactly the indexes the schemas declare', async () => {
        const schemas = ['apiKey', 'assignment', 'auditEvent', 'bulkAssignSession', 'hiatusRequest', 'lease'];
        const models = await Promise.all(
            [...schemas, 'taskRequest', 'user'].map(
                async (name) => (await import(`../../DB/Schemas/${name}.ts`)).default,
            ),
        );
        const declared = Object.fromEntries(
            models.map((model) => [
                model.collection.collectionName,
                model.schema
                    .indexes()
                    .map(([key, options]) => describeIndex({ key, ...options }))
                    .sort(),
            ]),
        );
        const migrated = await indexesOf(mongoose.connection.db);
        delete migrated.migrations;
        assert.deepEqual(migrated, declared);
    });
});
