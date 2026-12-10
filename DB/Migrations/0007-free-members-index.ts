import { requireIndexes } from './checks.ts';
import type { Migration } from './types.ts';

const OLD = 'discordUserId_1_status_1';
const LATEST = 'discordUserId_1_status_1_completedAt_-1_deadline_-1';

const migration: Migration = {
    id: '0007-free-members-index',
    description: "One index for a member's tasks by status, newest completion first",
    up: async ({ db }) => {
        const tasks = db.collection('assignments');
        await tasks.createIndex({ discordUserId: 1, status: 1, completedAt: -1, deadline: -1 });
        await tasks.dropIndex(OLD);
    },
    down: async ({ db }) => {
        const tasks = db.collection('assignments');
        await tasks.createIndex({ discordUserId: 1, status: 1 });
        await tasks.dropIndex(LATEST);
    },
    verify: ({ db }, direction) =>
        direction === 'up'
            ? requireIndexes(db.collection('assignments'), [LATEST], [OLD])
            : requireIndexes(db.collection('assignments'), [OLD], [LATEST]),
};

export default migration;
