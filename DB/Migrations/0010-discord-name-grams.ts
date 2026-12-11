import type { AnyBulkWriteOperation } from 'mongodb';
import { searchGramsOf } from '../../Utils/domain/search.ts';
import { requireIndexes, requireNone } from './checks.ts';
import type { Migration } from './types.ts';

const INDEX = 'discordNameGrams_1_joinedAt_-1__id_1';
const BATCH = 1_000;
const NAMED = { 'discord.displayName': { $type: 'string' } };

const migration: Migration = {
    id: '0010-discord-name-grams',
    description: 'Discord names and their indexed pieces, so member search finds the names Discord shows',
    up: async ({ db }) => {
        const users = db.collection('users');
        await users.createIndex({ discordNameGrams: 1, joinedAt: -1, _id: 1 });
        let batch: AnyBulkWriteOperation[] = [];
        for await (const { _id, discord } of users.find(NAMED, { projection: { 'discord.displayName': 1 } })) {
            const { displayName } = discord as { readonly displayName: string };
            batch.push({
                updateOne: {
                    filter: { _id },
                    update: { $set: { 'discord.names': [displayName], discordNameGrams: searchGramsOf(displayName) } },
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
        await users.updateMany(
            { $or: [{ discordNameGrams: { $exists: true } }, { 'discord.names': { $exists: true } }] },
            { $unset: { discordNameGrams: '', 'discord.names': '' } },
        );
        await users.dropIndex(INDEX);
    },
    verify: async ({ db }, direction) => {
        const users = db.collection('users');
        if (direction === 'up') {
            await requireIndexes(users, [INDEX], []);
            await requireNone(
                users,
                { ...NAMED, $or: [{ discordNameGrams: { $exists: false } }, { 'discord.names': { $exists: false } }] },
                'Discord names without search pieces',
            );
            return;
        }
        await requireIndexes(users, [], [INDEX]);
        await requireNone(
            users,
            { $or: [{ discordNameGrams: { $exists: true } }, { 'discord.names': { $exists: true } }] },
            'members with Discord name pieces',
        );
    },
};

export default migration;
