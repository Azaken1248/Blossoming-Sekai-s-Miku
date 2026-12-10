import type { Db } from 'mongodb';
import { requireNone } from './checks.ts';
import type { Migration } from './types.ts';

const STAMPED = [
    ['users', '$joinedAt'],
    ['assignments', '$assignedAt'],
] as const;

const MISSING = { $or: [{ createdAt: { $exists: false } }, { updatedAt: { $exists: false } }] };

const stamp = async (db: Db): Promise<void> => {
    for (const [name, field] of STAMPED) {
        const created = { $ifNull: ['$createdAt', field, { $toDate: '$_id' }] };
        await db
            .collection(name)
            .updateMany(MISSING, [
                { $set: { createdAt: created } },
                { $set: { updatedAt: { $ifNull: ['$updatedAt', '$createdAt'] } } },
            ]);
    }
};

const migration: Migration = {
    id: '0005-timestamps',
    description: 'createdAt and updatedAt on members and tasks, from when each was added',
    up: ({ db }) => stamp(db),
    down: async ({ db }) => {
        for (const [name] of STAMPED) {
            await db.collection(name).updateMany({}, { $unset: { createdAt: '', updatedAt: '' } });
        }
    },
    verify: async ({ db }, direction) => {
        for (const [name] of STAMPED) {
            await (direction === 'up'
                ? requireNone(db.collection(name), MISSING, `${name} without timestamps`)
                : requireNone(
                      db.collection(name),
                      { $or: [{ createdAt: { $exists: true } }, { updatedAt: { $exists: true } }] },
                      `${name} with timestamps`,
                  ));
        }
    },
};

export default migration;
