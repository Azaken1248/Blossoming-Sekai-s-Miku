import type { AnyBulkWriteOperation, Collection, Document } from 'mongodb';
import { searchGramsOf } from '../../Utils/domain/search.ts';
import { requireIndexes, requireNone } from './checks.ts';
import type { Migration } from './types.ts';

const INDEX = 'discordNameGrams_1_joinedAt_-1__id_1';
const OLD_INDEX = 'displayNameGrams_1_joinedAt_-1__id_1';
const BATCH = 1_000;
const NAMED = { 'discord.displayName': { $type: 'string' } };
const NEW_FIELDS = { $or: [{ discordNameGrams: { $exists: true } }, { 'discord.names': { $exists: true } }] };

const rewrite = async (users: Collection, set: (displayName: string) => Document) => {
    let batch: AnyBulkWriteOperation[] = [];
    for await (const { _id, discord } of users.find(NAMED, { projection: { 'discord.displayName': 1 } })) {
        const { displayName } = discord as { readonly displayName: string };
        batch.push({ updateOne: { filter: { _id }, update: { $set: set(displayName) } } });
        if (batch.length === BATCH) {
            await users.bulkWrite(batch, { ordered: false });
            batch = [];
        }
    }
    if (batch.length > 0) await users.bulkWrite(batch, { ordered: false });
};

const dropIfPresent = async (users: Collection, name: string) => {
    if (await users.indexExists(name)) await users.dropIndex(name);
};

const migration: Migration = {
    id: '0011-discord-name-grams',
    description:
        'Every Discord name and its indexed pieces, so member search finds nicknames and Discord usernames; replaces displayNameGrams',
    up: async ({ db }) => {
        const users = db.collection('users');
        await users.createIndex({ discordNameGrams: 1, joinedAt: -1, _id: 1 });
        await rewrite(users, (displayName) => ({
            'discord.names': [displayName],
            discordNameGrams: searchGramsOf(displayName),
        }));
        await users.updateMany({ displayNameGrams: { $exists: true } }, { $unset: { displayNameGrams: '' } });
        await dropIfPresent(users, OLD_INDEX);
    },
    down: async ({ db }) => {
        const users = db.collection('users');
        await users.createIndex({ displayNameGrams: 1, joinedAt: -1, _id: 1 });
        await rewrite(users, (displayName) => ({ displayNameGrams: searchGramsOf(displayName) }));
        await users.updateMany(NEW_FIELDS, { $unset: { discordNameGrams: '', 'discord.names': '' } });
        await dropIfPresent(users, INDEX);
    },
    verify: async ({ db }, direction) => {
        const users = db.collection('users');
        if (direction === 'up') {
            await requireIndexes(users, [INDEX], [OLD_INDEX]);
            await requireNone(
                users,
                { ...NAMED, $or: [{ discordNameGrams: { $exists: false } }, { 'discord.names': { $exists: false } }] },
                'Discord names without search pieces',
            );
            await requireNone(users, { displayNameGrams: { $exists: true } }, 'members with old display name pieces');
            return;
        }
        await requireIndexes(users, [OLD_INDEX], [INDEX]);
        await requireNone(users, NEW_FIELDS, 'members with Discord name pieces');
        await requireNone(
            users,
            { ...NAMED, displayNameGrams: { $exists: false } },
            'display names without search pieces',
        );
    },
};

export default migration;
