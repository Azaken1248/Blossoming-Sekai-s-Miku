import type { Db, IndexDescription } from 'mongodb';
import type { Migration } from './types.ts';

export const BASELINE: Readonly<Record<string, readonly IndexDescription[]>> = {
    apikeys: [],
    assignments: [
        { key: { status: 1, deadline: 1, _id: 1 } },
        { key: { discordUserId: 1, status: 1 } },
        { key: { assignedAt: -1, _id: 1 } },
        { key: { roleName: 1, status: 1 } },
        { key: { lateNotice: 1, _id: 1 }, partialFilterExpression: { lateNotice: true } },
    ],
    auditevents: [
        { key: { 'target.discordId': 1, at: -1 } },
        { key: { action: 1, at: -1 } },
        { key: { 'actor.id': 1, at: -1 } },
    ],
    bulkassignsessions: [{ key: { expiresAt: 1 }, expireAfterSeconds: 0 }],
    hiatusrequests: [{ key: { discordId: 1, requestedAt: -1 } }],
    leases: [],
    taskrequests: [
        { key: { discordId: 1, requestedAt: -1 } },
        {
            key: { kind: 1, taskId: 1 },
            unique: true,
            partialFilterExpression: { status: 'pending' },
            name: 'one_pending_per_task',
        },
    ],
    users: [{ key: { discordId: 1 }, unique: true }, { key: { joinedAt: -1, _id: 1 } }, { key: { strikes: -1 } }],
};

export class BaselineMismatchError extends Error {
    readonly missing: readonly string[];

    constructor(missing: readonly string[]) {
        super(`Indexes missing after the baseline: ${missing.join(', ')}`);
        this.name = 'BaselineMismatchError';
        this.missing = missing;
    }
}

const SIGNIFICANT = ['unique', 'partialFilterExpression', 'expireAfterSeconds'] as const;

export const describeIndex = (index: object): string => {
    const fields = index as Record<string, unknown>;
    return JSON.stringify([fields['key'], ...SIGNIFICANT.map((option) => fields[option] ?? null)]);
};

const collectionNames = async (db: Db): Promise<Set<string>> =>
    new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map(({ name }) => name));

const up = async ({ db }: { readonly db: Db }): Promise<void> => {
    const existing = await collectionNames(db);
    for (const [name, indexes] of Object.entries(BASELINE)) {
        if (!existing.has(name)) await db.createCollection(name);
        if (indexes.length > 0) await db.collection(name).createIndexes([...indexes]);
    }
};

const missingIndexes = async (db: Db): Promise<string[]> => {
    const missing: string[] = [];
    for (const [name, indexes] of Object.entries(BASELINE)) {
        const present = new Set((await db.collection(name).listIndexes().toArray()).map(describeIndex));
        missing.push(
            ...indexes
                .filter((index) => !present.has(describeIndex(index)))
                .map((index) => `${name} ${describeIndex(index)}`),
        );
    }
    return missing;
};

const baseline: Migration = {
    id: '0001-baseline',
    description: 'Create every collection and the indexes the app used to build at start-up',
    up,
    down: async () => {},
    verify: async ({ db }, direction) => {
        if (direction === 'down') return;
        const missing = await missingIndexes(db);
        if (missing.length > 0) throw new BaselineMismatchError(missing);
    },
};

export default baseline;
