import type { StoredTask } from '../../DB/Schemas/assignment.ts';
import { TASK_STATUS } from '../domain/model.ts';
import { deadlineAfterReview } from '../domain/reviews.ts';
import type { RepositoryDependencies } from './dependencies.ts';
import type { TaskRepository } from './types.ts';

export const createTaskReview = ({
    tasks,
    transaction,
    clock,
    limits,
}: RepositoryDependencies): Pick<TaskRepository, 'resumeAfterReview'> => ({
    resumeAfterReview: (id, requestedAt) =>
        transaction(async (session) => {
            const current = await tasks
                .findOne({ _id: id, status: TASK_STATUS.Pending, deadline: { $gt: requestedAt } })
                .session(session)
                .lean<StoredTask & { readonly deadline: Date }>();
            if (!current) return null;
            const answeredAt = clock.now();
            const { timeAfterReviewMs, timeAfterLateReminderMs } = limits();
            const after = deadlineAfterReview({
                deadline: current.deadline,
                topUpUsed: current.reviewTopUpUsed === true,
                requestedAt,
                answeredAt,
                leastMs: timeAfterReviewMs,
            });
            if (after.deadline.getTime() === current.deadline.getTime()) return null;
            const finalReminderSent = after.deadline.getTime() - answeredAt.getTime() <= timeAfterLateReminderMs;
            await tasks.updateOne({ _id: id }, { ...after, firstReminderSent: true, finalReminderSent }, { session });
            return { from: current.deadline, to: after.deadline };
        }),
});
