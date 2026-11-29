import type { MemberRepository, TaskRepository, TaskWithMember } from '../Utils/DBUtils/types.ts';
import { type AuditTrail, strikeChange, taskTarget } from '../Utils/domain/audit.ts';
import { DomainError } from '../Utils/domain/errors.ts';
import { resolveExtensionMs } from '../Utils/domain/extensions.ts';
import type { RoleRules, Task } from '../Utils/domain/model.ts';

interface Dependencies {
    readonly tasks: Pick<TaskRepository, 'findById' | 'completeAndForgive' | 'extend'>;
    readonly members: Pick<MemberRepository, 'findByDiscordId'>;
    readonly rules: () => RoleRules;
    readonly audit: AuditTrail;
}

export interface ExtensionApproved {
    readonly extensionMs: number;
    readonly deadline: Date;
}

export const createApprovalService = ({ tasks, members, rules, audit }: Dependencies) => {
    const deny = (task: Task, action: 'submission.denied' | 'extension.denied'): Promise<void> =>
        audit.within((note) => {
            note({ action, target: taskTarget(task) });
            return Promise.resolve();
        });

    return {
        find: (taskId: string): Promise<TaskWithMember | null> => tasks.findById(taskId),

        approveSubmission: (task: Task): Promise<{ strikes: number | null }> =>
            audit.within(async (note) => {
                const before = await members.findByDiscordId(task.discordUserId);
                const completed = await tasks.completeAndForgive(task.id);
                if (!completed) throw new DomainError('TASK_RESOLVED');
                note({ action: 'submission.approved', target: taskTarget(task) });
                const forgiven = before ? strikeChange(before.strikes, completed.strikes) : null;
                if (forgiven) note({ action: 'strike.forgiven', target: taskTarget(task), change: forgiven });
                return { strikes: completed.strikes };
            }),

        approveExtension: (task: Task): Promise<ExtensionApproved> =>
            audit.within(async (note) => {
                const extensionMs = resolveExtensionMs(task, { RULES: rules() }) ?? Number.NaN;
                const updated = await tasks.extend(task.id, extensionMs, task);
                note({
                    action: 'extension.approved',
                    target: taskTarget(task),
                    change: { deadline: { from: task.deadline, to: updated.deadline } },
                });
                return { extensionMs, deadline: updated.deadline };
            }),

        denySubmission: (task: Task) => deny(task, 'submission.denied'),
        denyExtension: (task: Task) => deny(task, 'extension.denied'),
    };
};

export type ApprovalService = ReturnType<typeof createApprovalService>;
