import type { Migration } from './types.ts';
import { requireNone } from './checks.ts';

const OLD_TO_NEW = { deboarded_at: 'deboardedAt', deboarded_statusMessage: 'deboardedMessage' } as const;
const NEW_TO_OLD = { deboardedAt: 'deboarded_at', deboardedMessage: 'deboarded_statusMessage' } as const;

const holding = (names: Readonly<Record<string, string>>) => ({
    $or: Object.keys(names).map((name) => ({ [name]: { $exists: true } })),
});

const migration: Migration = {
    id: '0006-deboarded-names',
    description: 'Rename deboarded_at and deboarded_statusMessage to deboardedAt and deboardedMessage',
    up: async ({ db }) => {
        await db.collection('users').updateMany(holding(OLD_TO_NEW), { $rename: OLD_TO_NEW });
    },
    down: async ({ db }) => {
        await db.collection('users').updateMany(holding(NEW_TO_OLD), { $rename: NEW_TO_OLD });
    },
    verify: ({ db }, direction) =>
        requireNone(
            db.collection('users'),
            holding(direction === 'up' ? OLD_TO_NEW : NEW_TO_OLD),
            direction === 'up' ? 'members with the old names' : 'members with the new names',
        ),
};

export default migration;
