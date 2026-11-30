import { type Model, Types } from 'mongoose';
import type { StoredApiKey } from '../../DB/Schemas/apiKey.ts';
import type { ApiScope } from '../domain/apiKeys.ts';
import { isObjectIdText } from '../domain/ids.ts';
import { MINUTE } from '../domain/durations.ts';
import type { Clock } from './types.ts';

export const LAST_USED_STEP = MINUTE;

export interface ApiKeyRecord {
    readonly id: string;
    readonly name: string;
    readonly scopes: readonly ApiScope[];
    readonly hash: string;
    readonly createdAt: Date;
    readonly lastUsedAt: Date | null;
    readonly revokedAt: Date | null;
}

export interface NewApiKey {
    readonly id: string;
    readonly name: string;
    readonly scopes: readonly ApiScope[];
    readonly hash: string;
}

interface Dependencies {
    readonly keys: Model<StoredApiKey>;
    readonly clock: Clock;
}

const toRecord = ({ _id, name, scopes, hash, createdAt, lastUsedAt, revokedAt }: StoredApiKey): ApiKeyRecord => ({
    id: _id.toString(),
    name,
    scopes,
    hash,
    createdAt,
    lastUsedAt,
    revokedAt,
});

export const createApiKeyRepository = ({ keys, clock }: Dependencies) => ({
    newId: (): string => new Types.ObjectId().toString(),

    insert: async ({ id, name, scopes, hash }: NewApiKey) => {
        const created = await keys.create({
            _id: new Types.ObjectId(id),
            name,
            scopes: [...scopes],
            hash,
            createdAt: clock.now(),
        });
        return toRecord(created.toObject());
    },

    find: async (id: string): Promise<ApiKeyRecord | null> => {
        if (!isObjectIdText(id)) return null;
        const stored = await keys.findById(id).lean<StoredApiKey>();
        return stored ? toRecord(stored) : null;
    },

    list: async (): Promise<ApiKeyRecord[]> => {
        const stored = await keys.find().sort({ createdAt: 1, _id: 1 }).lean<StoredApiKey[]>();
        return stored.map(toRecord);
    },

    revoke: async (id: string): Promise<ApiKeyRecord | null> => {
        if (!isObjectIdText(id)) return null;
        const stored = await keys
            .findOneAndUpdate(
                { _id: id, revokedAt: null },
                { $set: { revokedAt: clock.now() } },
                { returnDocument: 'after' },
            )
            .lean<StoredApiKey>();
        return stored ? toRecord(stored) : null;
    },

    markUsed: async (id: string): Promise<void> => {
        const now = clock.now();
        const stale = new Date(now.getTime() - LAST_USED_STEP);
        await keys.updateOne(
            { _id: id, $or: [{ lastUsedAt: null }, { lastUsedAt: { $lte: stale } }] },
            { $set: { lastUsedAt: now } },
        );
    },
});

export type ApiKeyRepository = ReturnType<typeof createApiKeyRepository>;
