import type { StoredTask } from '../../DB/Schemas/assignment.ts';
import type { StoredMember } from '../../DB/Schemas/user.ts';
import { TASK_STATUS } from '../domain/model.ts';
import { OPEN_STATUSES, WITHOUT_TASK_LIST, type RepositoryDependencies } from './dependencies.ts';
import { toTask } from './mappers.ts';
import type { MemberRepository } from './types.ts';

type MemberAvailability = Pick<MemberRepository, 'listFree' | 'findAvailability'>;

type FreeRow = Pick<StoredMember, 'discordId' | 'username' | 'isOnHiatus'> & { readonly lastTask: StoredTask[] };

const LATEST = { completedAt: -1, deadline: -1 } as const;

export const createMemberAvailability = ({ tasks, members }: RepositoryDependencies): MemberAvailability => ({
    listFree: async () => {
        const busyIds = await tasks.distinct('userId', { status: { $in: OPEN_STATUSES } });
        const stored = await members.aggregate<FreeRow>([
            { $match: { _id: { $nin: busyIds } } },
            { $project: { _id: 0, discordId: 1, username: 1, isOnHiatus: 1 } },
            {
                $lookup: {
                    from: tasks.collection.collectionName,
                    localField: 'discordId',
                    foreignField: 'discordUserId',
                    pipeline: [
                        { $match: { status: TASK_STATUS.Completed } },
                        { $sort: { deadline: -1 } },
                        { $limit: 1 },
                    ],
                    as: 'lastTask',
                },
            },
        ]);
        return stored.map(({ discordId, username, isOnHiatus, lastTask: [lastTask] }) => ({
            discordId,
            username: username ?? null,
            isOnHiatus: isOnHiatus ?? false,
            lastTask: lastTask ? toTask(lastTask) : null,
        }));
    },

    findAvailability: async (discordId) => {
        const stored = await members.findOne({ discordId }).select(WITHOUT_TASK_LIST).lean<StoredMember>();
        if (!stored) return null;
        const [activeTask, lastTask] = await Promise.all([
            tasks
                .findOne({ discordUserId: discordId, status: { $in: OPEN_STATUSES } })
                .sort(LATEST)
                .lean<StoredTask>(),
            tasks.findOne({ discordUserId: discordId, status: TASK_STATUS.Completed }).sort(LATEST).lean<StoredTask>(),
        ]);
        return {
            discordId: stored.discordId,
            username: stored.username ?? null,
            isOnHiatus: stored.isOnHiatus ?? false,
            isFree: activeTask === null,
            activeTask: activeTask ? toTask(activeTask) : null,
            lastTask: lastTask ? toTask(lastTask) : null,
        };
    },
});
