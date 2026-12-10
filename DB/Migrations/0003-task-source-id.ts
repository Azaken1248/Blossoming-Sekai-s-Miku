import { requireIndexes } from './checks.ts';
import type { Migration } from './types.ts';

export const SOURCE_INDEX = 'sourceId_1';

const migration: Migration = {
    id: '0003-task-source-id',
    description: 'Unique index on the source of each task, so a repeated request makes one task',
    up: async ({ db }) => {
        await db.collection('assignments').createIndexes([
            {
                key: { sourceId: 1 },
                name: SOURCE_INDEX,
                unique: true,
                partialFilterExpression: { sourceId: { $exists: true } },
            },
        ]);
    },
    down: async ({ db }) => {
        await db.collection('assignments').dropIndex(SOURCE_INDEX);
    },
    verify: ({ db }, direction) =>
        direction === 'up'
            ? requireIndexes(db.collection('assignments'), [SOURCE_INDEX], [])
            : requireIndexes(db.collection('assignments'), [], [SOURCE_INDEX]),
};

export default migration;
