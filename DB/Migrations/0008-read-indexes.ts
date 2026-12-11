import type { Db, IndexSpecification } from 'mongodb';
import { requireIndexes } from './checks.ts';
import type { Migration } from './types.ts';

interface IndexChange {
    readonly collection: string;
    readonly before?: { readonly name: string; readonly key: IndexSpecification };
    readonly after: { readonly name: string; readonly key: IndexSpecification };
}

export const READ_INDEXES: readonly IndexChange[] = [
    {
        collection: 'users',
        before: { name: 'strikes_-1', key: { strikes: -1 } },
        after: { name: 'strikes_-1__id_1', key: { strikes: -1, _id: 1 } },
    },
    {
        collection: 'assignments',
        after: { name: 'discordUserId_1_assignedAt_-1__id_1', key: { discordUserId: 1, assignedAt: -1, _id: 1 } },
    },
    {
        collection: 'auditevents',
        before: { name: 'target.discordId_1_at_-1', key: { 'target.discordId': 1, at: -1 } },
        after: { name: 'target.discordId_1_at_-1__id_1', key: { 'target.discordId': 1, at: -1, _id: 1 } },
    },
];

const swap = async (db: Db, add: 'before' | 'after', remove: 'before' | 'after') => {
    for (const change of READ_INDEXES) {
        const collection = db.collection(change.collection);
        const added = change[add];
        const removed = change[remove];
        if (added) await collection.createIndex(added.key);
        if (removed) await collection.dropIndex(removed.name);
    }
};

const check = async (db: Db, present: 'before' | 'after', absent: 'before' | 'after') => {
    for (const change of READ_INDEXES) {
        const names = (side: 'before' | 'after') => (change[side] ? [change[side].name] : []);
        await requireIndexes(db.collection(change.collection), names(present), names(absent));
    }
};

const migration: Migration = {
    id: '0008-read-indexes',
    description: 'Indexes that serve the strikes list, member history and audit pages without an in-memory sort',
    up: ({ db }) => swap(db, 'after', 'before'),
    down: ({ db }) => swap(db, 'before', 'after'),
    verify: ({ db }, direction) => (direction === 'up' ? check(db, 'after', 'before') : check(db, 'before', 'after')),
};

export default migration;
