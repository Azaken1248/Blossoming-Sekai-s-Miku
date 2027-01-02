import type { OpenedRequest, TaskRequestRepository } from '../Utils/DBUtils/taskRequests.ts';
import type { Clock, TaskRepository } from '../Utils/DBUtils/types.ts';
import { isCalled, isPending, taskTitle } from '../Utils/domain/assignments.ts';
import type { AuditTrail } from '../Utils/domain/audit.ts';
import { DomainError } from '../Utils/domain/errors.ts';
import { canExtend, resolveExtensionMs } from '../Utils/domain/extensions.ts';
import { type NonEmpty, isNonEmpty } from '../Utils/domain/lists.ts';
import type { Limits, RoleRules, Task } from '../Utils/domain/model.ts';
import { askedInTime } from '../Utils/domain/reviews.ts';
import { type ReviewStores, settleBeforeAsking } from './unansweredRequests.ts';

interface Dependencies {
    readonly tasks: ReviewStores['tasks'] & Pick<TaskRepository, 'setSubmissionChannel' | 'listOpen'>;
    readonly rules: () => RoleRules;
    readonly limits: () => Limits;
    readonly requests: ReviewStores['requests'] & Pick<TaskRequestRepository, 'open' | 'waitingFor'>;
    readonly audit: AuditTrail;
    readonly clock: Clock;
}

export interface ExtensionRequest {
    readonly discordId: string;
    readonly requestedBy: string;
    readonly reason: string;
    readonly taskName?: string | null;
    readonly channelId?: string | null;
}

export interface ExtensionOutcome extends OpenedRequest {
    readonly task: Task;
    readonly extensionMs: number;
}

const choose = (pending: NonEmpty<Task>, taskName: string | null | undefined): Task => {
    if (taskName) {
        const task = pending.find(isCalled(taskName));
        if (!task) throw new DomainError('TASK_NAME_UNKNOWN', { taskName });
        return task;
    }
    if (pending.length > 1) throw new DomainError('TASK_AMBIGUOUS', { tasks: pending });
    return pending[0];
};

const requireTimeLeft = async ({ requests, clock }: Pick<Dependencies, 'requests' | 'clock'>, task: Task) => {
    if (askedInTime(clock.now(), task.deadline)) return;
    const waiting = await requests.waitingFor([task.id]);
    if (!waiting.some(({ kind }) => kind === 'extension')) {
        throw new DomainError('DEADLINE_PASSED', { title: taskTitle(task) });
    }
};

export const createExtensionService = ({ tasks, rules, limits, requests, audit, clock }: Dependencies) => ({
    request: async ({
        discordId,
        requestedBy,
        reason,
        taskName,
        channelId,
    }: ExtensionRequest): Promise<ExtensionOutcome> => {
        const pending = (await tasks.listOpen(discordId)).filter(isPending);
        if (!isNonEmpty(pending)) throw new DomainError('NO_PENDING_TASKS');
        if (reason.trim() === '') throw new DomainError('REASON_REQUIRED');
        const chosen = choose(pending, taskName);
        if (!chosen.deadline) throw new DomainError('TASK_PAUSED');
        if (!canExtend(chosen, limits().extensionsPerTask)) throw new DomainError('ALREADY_EXTENDED');
        const task = await settleBeforeAsking({ tasks, requests, audit }, 'extension', chosen);
        await requireTimeLeft({ requests, clock }, task);
        const extensionMs = resolveExtensionMs(task, rules());
        if (channelId) await tasks.setSubmissionChannel(task.id, channelId);
        const opened = await requests.open({
            kind: 'extension',
            taskId: task.id,
            discordId,
            requestedBy,
            reason,
            channelId: channelId ?? null,
        });
        return { task, extensionMs, ...opened };
    },
});

export type ExtensionService = ReturnType<typeof createExtensionService>;
