import type { TaskRequestRepository } from '../Utils/DBUtils/taskRequests.ts';
import type { MemberRepository, TaskRepository } from '../Utils/DBUtils/types.ts';
import { isOpen } from '../Utils/domain/assignments.ts';
import { DomainError } from '../Utils/domain/errors.ts';
import { type NonEmpty, isNonEmpty } from '../Utils/domain/lists.ts';
import type { Task } from '../Utils/domain/model.ts';

interface Dependencies {
    readonly tasks: Pick<TaskRepository, 'setSubmissionChannel'>;
    readonly members: Pick<MemberRepository, 'findProfile'>;
    readonly requests: Pick<TaskRequestRepository, 'open' | 'withdraw'>;
}

export interface OpenedRequest {
    readonly requestId: string;
    readonly created: boolean;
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

const sameText = (left: string, right: string) => left.toLowerCase() === right.toLowerCase();

const isCalled = (wanted: string) => (task: Task) => sameText(task.taskName, wanted) || sameText(task.taskType, wanted);

export const createSubmissionService = ({ tasks, members, requests }: Dependencies) => {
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
            const profile = await members.findProfile(request.discordId);
            const open = profile?.assignments.filter(isOpen) ?? [];
            if (!isNonEmpty(open)) throw new DomainError('NO_PENDING_TASKS');
            const task = choose(open, request);
            if (!task) return { kind: 'choose', tasks: open };
            if (request.channelId) await tasks.setSubmissionChannel(task.id, request.channelId);
            const opened = await requests.open({
                kind: 'submission',
                taskId: task.id,
                discordId: request.discordId,
                requestedBy: request.requestedBy,
                reason: null,
                channelId: request.channelId ?? null,
            });
            return { kind: 'request', task, requestId: opened.request.id, created: opened.created };
        },

        withdraw: async ({ requestId, created }: OpenedRequest): Promise<void> => {
            if (created) await requests.withdraw(requestId);
        },
    };
};

export type SubmissionService = ReturnType<typeof createSubmissionService>;
