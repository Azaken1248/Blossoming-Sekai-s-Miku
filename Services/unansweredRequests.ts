import type { TaskRequest, TaskRequestRepository } from '../Utils/DBUtils/taskRequests.ts';
import type { TaskRepository } from '../Utils/DBUtils/types.ts';
import { isOpen } from '../Utils/domain/assignments.ts';
import { type AuditTrail, type Note, taskTarget } from '../Utils/domain/audit.ts';
import type { Task } from '../Utils/domain/model.ts';
import type { TaskRequestKind } from '../Utils/domain/requests.ts';
import { EXPIRED_ACTION } from '../Utils/domain/reviews.ts';

export interface ReviewStores {
    readonly tasks: Pick<TaskRepository, 'findById' | 'resumeAfterReview'>;
    readonly requests: Pick<TaskRequestRepository, 'expire' | 'unansweredFor'>;
}

export const settleUnanswered = async (
    { tasks, requests }: ReviewStores,
    request: TaskRequest,
    note: Note,
): Promise<Task | null> => {
    if (!(await requests.expire(request.id))) return null;
    const task = await tasks.findById(request.taskId);
    if (!task || !isOpen(task)) return null;
    const moved = await tasks.resumeAfterReview(task.id, request.requestedAt);
    note({
        action: EXPIRED_ACTION[request.kind],
        target: taskTarget(task),
        ...(moved ? { change: { deadline: moved } } : {}),
    });
    return moved ? { ...task, deadline: moved.to } : task;
};

export const settleBeforeAsking = async (
    { audit, ...stores }: ReviewStores & { readonly audit: AuditTrail },
    kind: TaskRequestKind,
    task: Task,
): Promise<Task> => {
    const unanswered = await stores.requests.unansweredFor(kind, task.id);
    if (!unanswered) return task;
    return (await audit.within((note) => settleUnanswered(stores, unanswered, note))) ?? task;
};
