import type { OpenedRequest, TaskRequestRepository } from '../Utils/DBUtils/taskRequests.ts';
import type { TaskRepository } from '../Utils/DBUtils/types.ts';
import type { AuditTrail } from '../Utils/domain/audit.ts';
import { isCalled } from '../Utils/domain/assignments.ts';
import { DomainError } from '../Utils/domain/errors.ts';
import { type NonEmpty, isNonEmpty } from '../Utils/domain/lists.ts';
import type { Task } from '../Utils/domain/model.ts';
import { type ReviewStores, settleBeforeAsking } from './unansweredRequests.ts';

interface Dependencies {
    readonly tasks: ReviewStores['tasks'] & Pick<TaskRepository, 'setSubmissionChannel' | 'listOpen'>;
    readonly requests: ReviewStores['requests'] & Pick<TaskRequestRepository, 'open'>;
    readonly audit: AuditTrail;
}

export interface SubmissionRequest {
    readonly discordId: string;
    readonly requestedBy: string;
    readonly taskId?: string | null;
    readonly taskName?: string | null;
    readonly channelId?: string | null;
}

export type SubmissionOutcome =
    | ({ readonly kind: 'request'; readonly task: Task } & OpenedRequest)
    | { readonly kind: 'choose'; readonly tasks: readonly Task[] };

export const createSubmissionService = ({ tasks, requests, audit }: Dependencies) => {
    const choose = (open: NonEmpty<Task>, { taskId, taskName }: SubmissionRequest): Task | null => {
        if (taskId) {
            const task = open.find(({ id }) => id === taskId);
            if (!task) throw new DomainError('TASK_GONE');
            return task;
        }
        if (taskName) {
            const task = open.find(isCalled(taskName));
            if (!task) throw new DomainError('TASK_NAME_UNKNOWN', { taskName });
            return task;
        }
        return open.length === 1 ? open[0] : null;
    };

    return {
        request: async (request: SubmissionRequest): Promise<SubmissionOutcome> => {
            const open = await tasks.listOpen(request.discordId);
            if (!isNonEmpty(open)) throw new DomainError('NO_PENDING_TASKS');
            const chosen = choose(open, request);
            if (!chosen) return { kind: 'choose', tasks: open };
            const task = await settleBeforeAsking({ tasks, requests, audit }, 'submission', chosen);
            if (request.channelId) await tasks.setSubmissionChannel(task.id, request.channelId);
            const opened = await requests.open({
                kind: 'submission',
                taskId: task.id,
                discordId: request.discordId,
                requestedBy: request.requestedBy,
                reason: null,
                channelId: request.channelId ?? null,
            });
            return { kind: 'request', task, ...opened };
        },
    };
};

export type SubmissionService = ReturnType<typeof createSubmissionService>;
