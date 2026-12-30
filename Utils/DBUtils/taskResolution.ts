import type { StoredTask } from '../../DB/Schemas/assignment.ts';
import { TASK_STATUS } from '../domain/model.ts';
import { OPEN_STATUSES, type RepositoryDependencies } from './dependencies.ts';
import { toTask } from './mappers.ts';
import { addStrikeOnce, decrementStrikes } from './strikeUpdates.ts';
import type { StrikeMove, TaskRepository } from './types.ts';

const completion = (now: Date) => [
    {
        $set: {
            status: TASK_STATUS.Completed,
            completedAt: now,
            deadline: { $ifNull: ['$deadline', now] },
            pausedAt: null,
        },
    },
];

const noticeOf = ({ from, to }: StrikeMove) => ({
    $set: { lateNotice: true, lateStrikes: to, lateStrikeAdded: to > from },
    $unset: { lateNoticePosted: 1 },
});

type TaskResolution = Pick<TaskRepository, 'complete' | 'completeAndForgive' | 'markLateAndStrike'>;

export const createTaskResolution = ({
    tasks,
    members,
    transaction,
    clock,
    limits,
}: RepositoryDependencies): TaskResolution => ({
    complete: async (id) => {
        const stored = await tasks
            .findOneAndUpdate({ _id: id, status: { $in: OPEN_STATUSES } }, completion(clock.now()), {
                returnDocument: 'after',
                updatePipeline: true,
            })
            .lean<StoredTask>();
        return stored ? toTask(stored) : null;
    },

    completeAndForgive: (id) =>
        transaction(async (session) => {
            const stored = await tasks
                .findOneAndUpdate({ _id: id, status: { $in: OPEN_STATUSES } }, completion(clock.now()), {
                    returnDocument: 'after',
                    session,
                    updatePipeline: true,
                })
                .lean<StoredTask>();
            if (!stored) return null;
            const strikes = await decrementStrikes(members, { _id: stored.userId });
            return { task: toTask(stored), strikes };
        }),

    markLateAndStrike: (id) =>
        transaction(async (session) => {
            const stored = await tasks
                .findOneAndUpdate(
                    { _id: id, status: TASK_STATUS.Pending, deadline: { $lt: clock.now() } },
                    { status: TASK_STATUS.Late },
                    { returnDocument: 'after', session },
                )
                .lean<StoredTask>();
            if (!stored) return { outcome: 'skipped' };
            const change = await addStrikeOnce(members, { _id: stored.userId }, limits().strikes);
            if (change) {
                await tasks.updateOne({ _id: stored._id }, noticeOf(change), { session });
            }
            return { outcome: 'late', change };
        }),
});
