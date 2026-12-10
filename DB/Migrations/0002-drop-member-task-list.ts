import type { Db, ObjectId } from 'mongodb';
import { MigrationCheckError, requireNone } from './checks.ts';
import type { Migration } from './types.ts';

const members = (db: Db) => db.collection('users');

const listedTasks = async (db: Db): Promise<number> => {
    const [row] = await members(db)
        .aggregate<{ total: number }>([
            { $group: { _id: null, total: { $sum: { $size: { $ifNull: ['$assignments', []] } } } } },
        ])
        .toArray();
    return row?.total ?? 0;
};

const ownedTasks = async (db: Db): Promise<number> => {
    const [row] = await db
        .collection('assignments')
        .aggregate<{ total: number }>([
            { $lookup: { from: 'users', localField: 'userId', foreignField: '_id', as: 'owner' } },
            { $match: { owner: { $ne: [] } } },
            { $count: 'total' },
        ])
        .toArray();
    return row?.total ?? 0;
};

const migration: Migration = {
    id: '0002-drop-member-task-list',
    description: "Remove each member's task id list; tasks are found by their member instead",
    up: async ({ db }) => {
        await members(db).updateMany({ assignments: { $exists: true } }, { $unset: { assignments: '' } });
    },
    down: async ({ db }) => {
        await members(db).updateMany({}, { $set: { assignments: [] } });
        const owners = db
            .collection('assignments')
            .aggregate<{ _id: ObjectId; ids: ObjectId[] }>([{ $group: { _id: '$userId', ids: { $push: '$_id' } } }]);
        for await (const { _id, ids } of owners) {
            await members(db).updateOne({ _id }, { $set: { assignments: ids } });
        }
    },
    verify: async ({ db }, direction) => {
        if (direction === 'up') {
            await requireNone(members(db), { assignments: { $exists: true } }, 'members still holding a task list');
            return;
        }
        const [listed, owned] = await Promise.all([listedTasks(db), ownedTasks(db)]);
        if (listed !== owned)
            throw new MigrationCheckError(
                `task lists hold ${String(listed)} of ${String(owned)} tasks`,
                Math.abs(owned - listed),
            );
    },
};

export default migration;
