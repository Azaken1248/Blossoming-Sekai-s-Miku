import type { AnyBulkWriteOperation } from 'mongodb';
import { searchGramsOf } from '../../Utils/domain/search.ts';
import { requireIndexes, requireNone } from './checks.ts';
import type { Migration } from './types.ts';

const INDEX = 'searchGrams_1_joinedAt_-1__id_1';
const BATCH = 1_000;

const migration: Migration = {
    id: '0009-member-search-grams',
    description: 'Indexed name pieces so member search finds any part of a name without reading every member',
    up: async ({ db }) => {
        const users = db.collection('users');
        await users.createIndex({ searchGrams: 1, joinedAt: -1, _id: 1 });
        let batch: AnyBulkWriteOperation[] = [];
        for await (const { _id, discordId, username } of users.find(
            {},
            { projection: { discordId: 1, username: 1 } },
        )) {
            batch.push({
                updateOne: {
                    filter: { _id },
                    update: { $set: { searchGrams: searchGramsOf(discordId as string, username as string | null) } },
                },
            });
            if (batch.length === BATCH) {
                await users.bulkWrite(batch, { ordered: false });
                batch = [];
            }
        }
        if (batch.length > 0) await users.bulkWrite(batch, { ordered: false });
    },
    down: async ({ db }) => {
        const users = db.collection('users');
        await users.updateMany({ searchGrams: { $exists: true } }, { $unset: { searchGrams: '' } });
        await users.dropIndex(INDEX);
    },
    verify: async ({ db }, direction) => {
        const users = db.collection('users');
        if (direction === 'up') {
            await requireIndexes(users, [INDEX], []);
            await requireNone(users, { searchGrams: { $exists: false } }, 'members without search pieces');
            return;
        }
        await requireIndexes(users, [], [INDEX]);
        await requireNone(users, { searchGrams: { $exists: true } }, 'members with search pieces');
    },
};

export default migration;
