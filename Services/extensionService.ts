import type { TaskRequestRepository } from '../Utils/DBUtils/taskRequests.ts';
import type { MemberRepository, TaskRepository } from '../Utils/DBUtils/types.ts';
import { isPending } from '../Utils/domain/assignments.ts';
import { DomainError } from '../Utils/domain/errors.ts';
import { canExtend, resolveExtensionMs } from '../Utils/domain/extensions.ts';
import { type NonEmpty, isNonEmpty } from '../Utils/domain/lists.ts';
import type { RoleRules, Task } from '../Utils/domain/model.ts';

interface Dependencies {
    readonly tasks: Pick<TaskRepository, 'setSubmissionChannel'>;
    readonly members: Pick<MemberRepository, 'findProfile'>;
    readonly rules: () => RoleRules;
    readonly requests: Pick<TaskRequestRepository, 'open' | 'withdraw'>;
}

export interface ExtensionRequest {
    readonly discordId: string;
    readonly requestedBy: string;
    readonly reason: string;
    readonly taskName?: string | null;
    readonly channelId?: string | null;
}

export interface ExtensionOutcome {
    readonly task: Task;
    readonly extensionMs: number | undefined;
    readonly requestId: string;
    readonly created: boolean;
}

const isCalled = (wanted: string) => (task: Task) =>
    task.taskName.toLowerCase() === wanted.toLowerCase() || task.taskType === wanted;

const choose = (pending: NonEmpty<Task>, taskName: string | null | undefined): Task => {
    if (taskName) {
        const task = pending.find(isCalled(taskName));
        if (!task) throw new DomainError('TASK_NAME_UNKNOWN', { taskName });
        return task;
    }
    if (pending.length > 1) throw new DomainError('TASK_AMBIGUOUS', { tasks: pending });
    return pending[0];
};

export const createExtensionService = ({ tasks, members, rules, requests }: Dependencies) => ({
    request: async ({
        discordId,
        requestedBy,
        reason,
        taskName,
        channelId,
    }: ExtensionRequest): Promise<ExtensionOutcome> => {
        const profile = await members.findProfile(discordId);
        const pending = profile?.assignments.filter(isPending) ?? [];
        if (!isNonEmpty(pending)) throw new DomainError('NO_PENDING_TASKS');
        if (reason.trim() === '') throw new DomainError('REASON_REQUIRED');
        const task = choose(pending, taskName);
        if (!canExtend(task)) throw new DomainError('ALREADY_EXTENDED');
        const extensionMs = resolveExtensionMs(task, { RULES: rules() });
        if (channelId) await tasks.setSubmissionChannel(task.id, channelId);
        const opened = await requests.open({
            kind: 'extension',
            taskId: task.id,
            discordId,
            requestedBy,
            reason,
            channelId: channelId ?? null,
        });
        return { task, extensionMs, requestId: opened.request.id, created: opened.created };
    },

    withdraw: async ({ requestId, created }: Pick<ExtensionOutcome, 'requestId' | 'created'>): Promise<void> => {
        if (created) await requests.withdraw(requestId);
    },
});

export type ExtensionService = ReturnType<typeof createExtensionService>;
