import { after, before } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { startDatabase } from '../support/database.js';

const IDS = [
    '0002-drop-member-task-list',
    '0003-task-source-id',
    '0004-extended-from-count',
    '0005-timestamps',
    '0006-deboarded-names',
    '0007-free-members-index',
    '0008-read-indexes',
    '0009-member-search-grams',
    '0010-display-name-grams',
    '0011-discord-name-grams',
];

export const useMigrationSteps = (name) => {
    let database;
    let baseline;
    let MigrationCheckError;
    let fresh = 0;
    const steps = {};

    before(async () => {
        database = await startDatabase(name);
        ({ default: baseline } = await import('../../DB/Migrations/0001-baseline.ts'));
        ({ MigrationCheckError } = await import('../../DB/Migrations/checks.ts'));
        for (const id of IDS) steps[id] = (await import(`../../DB/Migrations/${id}.ts`)).default;
    });

    after(() => database.stop());

    const emptyDatabase = async () => {
        fresh += 1;
        const db = mongoose.connection.client.db(`${name}_${String(fresh)}`);
        await baseline.up({ db });
        return { db };
    };

    const roundTrip = async (migration, context) => {
        await migration.up(context);
        await migration.verify(context, 'up');
        await migration.down(context);
        await migration.verify(context, 'down');
    };

    const rejectsCheck = (promise) =>
        assert.rejects(promise, (error) => {
            assert.ok(error instanceof MigrationCheckError);
            return true;
        });

    const indexesOf = async ({ db }, collection) =>
        (await db.collection(collection).listIndexes().toArray()).map(({ name: index }) => index);

    return { steps, emptyDatabase, roundTrip, rejectsCheck, indexesOf };
};
