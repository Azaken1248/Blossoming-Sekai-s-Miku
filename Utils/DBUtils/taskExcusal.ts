import { TASK_STATUS } from '../domain/model.ts';
import { openTasksOf, type RepositoryDependencies } from './dependencies.ts';
import { toTask } from './mappers.ts';
import type { TaskRepository } from './types.ts';

const excused = (now: Date) => [
    { $set: { status: TASK_STATUS.Excused, deadline: { $ifNull: ['$deadline', now] }, pausedAt: null } },
    { $unset: ['lateNotice', 'lateStrikes', 'lateStrikeAdded', 'lateNoticePosted'] },
];

export const createTaskExcusal = ({
    tasks,
    transaction,
    clock,
}: RepositoryDependencies): Pick<TaskRepository, 'excuseOpen'> => ({
    excuseOpen: (discordUserId) =>
        transaction(async (session) => {
            const open = await openTasksOf(tasks, discordUserId).session(session);
            if (open.length > 0) {
                await tasks.updateMany({ _id: { $in: open.map(({ _id }) => _id) } }, excused(clock.now()), {
                    session,
                    updatePipeline: true,
                });
            }
            return open.map(toTask);
        }),
});
