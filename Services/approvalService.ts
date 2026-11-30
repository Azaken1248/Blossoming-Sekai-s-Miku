import type { TaskRequestRepository } from '../Utils/DBUtils/taskRequests.ts';
import type { MemberRepository, TaskRepository, TaskWithMember } from '../Utils/DBUtils/types.ts';
import { type AuditTrail, strikeChange, taskTarget } from '../Utils/domain/audit.ts';
import { DomainError } from '../Utils/domain/errors.ts';
import { resolveExtensionMs } from '../Utils/domain/extensions.ts';
import type { RoleRules, Task } from '../Utils/domain/model.ts';
import type { TaskRequestKind } from '../Utils/domain/requests.ts';

interface Dependencies {
    readonly tasks: Pick<TaskRepository, 'findById' | 'completeAndForgive' | 'extend'>;
    readonly members: Pick<MemberRepository, 'findByDiscordId'>;
    readonly rules: () => RoleRules;
    readonly audit: AuditTrail;
    readonly requests: Pick<TaskRequestRepository, 'decide'>;
}

export interface ExtensionApproved {
    readonly extensionMs: number;
    readonly deadline: Date;
}

export const createApprovalService = ({ tasks, members, rules, audit, requests }: Dependencies) => {
    const deny = (task: Task, kind: TaskRequestKind, decidedBy: string): Promise<void> =>
        audit.within(async (note) => {
            await requests.decide(kind, task.id, 'deny', decidedBy);
            note({
                action: kind === 'submission' ? 'submission.denied' : 'extension.denied',
                target: taskTarget(task),
            });
        });

    return {
        find: (taskId: string): Promise<TaskWithMember | null> => tasks.findById(taskId),

        approveSubmission: (task: Task, decidedBy: string): Promise<{ strikes: number | null }> =>
            audit.within(async (note) => {
                const before = await members.findByDiscordId(task.discordUserId);
                const completed = await tasks.completeAndForgive(task.id);
                if (!completed) throw new DomainError('TASK_RESOLVED');
                await requests.decide('submission', task.id, 'approve', decidedBy);
                note({ action: 'submission.approved', target: taskTarget(task) });
                const forgiven = before ? strikeChange(before.strikes, completed.strikes) : null;
                if (forgiven) note({ action: 'strike.forgiven', target: taskTarget(task), change: forgiven });
                return { strikes: completed.strikes };
            }),

        approveExtension: (task: Task, decidedBy: string): Promise<ExtensionApproved> =>
            audit.within(async (note) => {
                const extensionMs = resolveExtensionMs(task, { RULES: rules() }) ?? Number.NaN;
                const updated = await tasks.extend(task.id, extensionMs, task);
                await requests.decide('extension', task.id, 'approve', decidedBy);
                note({
                    action: 'extension.approved',
                    target: taskTarget(task),
                    change: { deadline: { from: task.deadline, to: updated.deadline } },
                });
                return { extensionMs, deadline: updated.deadline };
            }),

        denySubmission: (task: Task, decidedBy: string) => deny(task, 'submission', decidedBy),
        denyExtension: (task: Task, decidedBy: string) => deny(task, 'extension', decidedBy),
    };
};

export type ApprovalService = ReturnType<typeof createApprovalService>;
