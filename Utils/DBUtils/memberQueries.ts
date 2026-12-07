import type { StoredTask } from '../../DB/Schemas/assignment.ts';
import type { StoredMember } from '../../DB/Schemas/user.ts';
import { TASK_STATUS } from '../domain/model.ts';
import { statusCounts } from '../domain/taskGroups.ts';
import { openTasksOf, WITHOUT_TASK_LIST, type RepositoryDependencies } from './dependencies.ts';
import { toMember, toTask } from './mappers.ts';
import type { MemberRepository } from './types.ts';

type MemberQueries = Pick<
    MemberRepository,
    'findByDiscordId' | 'findByIds' | 'findProfile' | 'isActive' | 'countWithStrikes' | 'pageWithStrikes'
>;

export const RECENT_COMPLETED = 5;

const STRUCK = { strikes: { $gt: 0 } };

interface StoredStatusCount {
    readonly _id: string | null;
    readonly count: number;
}

const strikeReads = (members: RepositoryDependencies['members']) => ({
    countWithStrikes: () => members.countDocuments(STRUCK),

    pageWithStrikes: async (skip: number, limit: number) => {
        const stored = await members
            .find(STRUCK)
            .sort({ strikes: -1, _id: 1 })
            .skip(skip)
            .limit(limit)
            .select(WITHOUT_TASK_LIST)
            .lean<StoredMember[]>();
        return stored.map(toMember);
    },
});

export const createMemberQueries = ({ members, tasks }: RepositoryDependencies): MemberQueries => ({
    findByDiscordId: async (discordId) => {
        const stored = await members.findOne({ discordId }).select(WITHOUT_TASK_LIST).lean<StoredMember>();
        return stored ? toMember(stored) : null;
    },

    findByIds: async (ids) => {
        const stored = await members
            .find({ _id: { $in: ids } })
            .select(WITHOUT_TASK_LIST)
            .lean<StoredMember[]>();
        return stored.map(toMember);
    },

    findProfile: async (discordId) => {
        const stored = await members.findOne({ discordId }).select(WITHOUT_TASK_LIST).lean<StoredMember>();
        if (!stored) return null;
        const [counts, open, recentCompleted] = await Promise.all([
            tasks.aggregate<StoredStatusCount>([
                { $match: { discordUserId: discordId } },
                { $group: { _id: '$status', count: { $sum: 1 } } },
            ]),
            openTasksOf(tasks, discordId),
            tasks
                .find({ discordUserId: discordId, status: TASK_STATUS.Completed })
                .sort({ _id: -1 })
                .limit(RECENT_COMPLETED)
                .lean<StoredTask[]>(),
        ]);
        return {
            ...toMember(stored),
            counts: statusCounts(counts.map(({ _id, count }) => ({ status: _id, count }))),
            open: open.map(toTask),
            recentCompleted: recentCompleted.map(toTask),
        };
    },

    isActive: async (discordId) => (await members.exists({ discordId, isDeboarded: { $ne: true } })) !== null,

    ...strikeReads(members),
});
