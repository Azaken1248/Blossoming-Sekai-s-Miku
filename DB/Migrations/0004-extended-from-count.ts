import { requireNone } from './checks.ts';
import type { Migration } from './types.ts';

const NO_COUNT = { $or: [{ extensionCount: { $exists: false } }, { extensionCount: { $in: [0, null] } }] };

const migration: Migration = {
    id: '0004-extended-from-count',
    description: 'Keep extensions in extensionCount only; extended means a count above zero',
    up: async ({ db }) => {
        const tasks = db.collection('assignments');
        await tasks.updateMany({ hasExtended: true, ...NO_COUNT }, { $set: { extensionCount: 1 } });
        await tasks.updateMany({ hasExtended: { $exists: true } }, { $unset: { hasExtended: '' } });
    },
    down: async ({ db }) => {
        await db
            .collection('assignments')
            .updateMany({}, [{ $set: { hasExtended: { $gt: [{ $ifNull: ['$extensionCount', 0] }, 0] } } }]);
    },
    verify: ({ db }, direction) =>
        direction === 'up'
            ? requireNone(
                  db.collection('assignments'),
                  { hasExtended: { $exists: true } },
                  'tasks still holding hasExtended',
              )
            : requireNone(
                  db.collection('assignments'),
                  { hasExtended: { $exists: false } },
                  'tasks without hasExtended',
              ),
};

export default migration;
