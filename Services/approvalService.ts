import type { TaskRequest, TaskRequestRepository } from '../Utils/DBUtils/taskRequests.ts';
import type { MemberRepository, TaskRepository, TaskWithMember } from '../Utils/DBUtils/types.ts';
import { isOpen } from '../Utils/domain/assignments.ts';
import { type AuditTrail, strikeChange, taskTarget } from '../Utils/domain/audit.ts';
import { DomainError } from '../Utils/domain/errors.ts';
import { resolveExtensionMs } from '../Utils/domain/extensions.ts';
import type { HiatusDecision, RoleRules, Task } from '../Utils/domain/model.ts';
import type { TaskRequestKind } from '../Utils/domain/requests.ts';

interface Dependencies {
    readonly tasks: Pick<TaskRepository, 'findById' | 'completeAndForgive' | 'extend' | 'resumeAfterReview'>;
    readonly members: Pick<MemberRepository, 'findByDiscordId'>;
    readonly rules: () => RoleRules;
    readonly audit: AuditTrail;
    readonly requests: Pick<TaskRequestRepository, 'find' | 'latestFor' | 'decide'>;
}

export interface ExtensionApproved {
    readonly extensionMs: number;
    readonly deadline: Date;
}

export interface SubmissionApproved {
    readonly strikes: number | null;
    readonly forgiven: boolean;
}

export interface Denied {
    readonly newDeadline: Date | null;
}

export interface AskedApproval {
    readonly task: Task;
    readonly request: TaskRequest | null;
}

export interface FoundApproval {
    readonly task: TaskWithMember | null;
    readonly request: TaskRequest | null;
}

const findApproval =
    ({ tasks, requests }: Pick<Dependencies, 'tasks' | 'requests'>) =>
    async (kind: TaskRequestKind, id: string): Promise<FoundApproval> => {
        const stored = await requests.find(kind, id);
        const task = await tasks.findById(stored?.taskId ?? id);
        if (stored || !task) return { task, request: stored };
        return { task, request: await requests.latestFor(kind, task) };
    };

type Settle = (asked: AskedApproval, decision: HiatusDecision, decidedBy: string) => Promise<void>;

const denyWith =
    ({ tasks, audit }: Pick<Dependencies, 'tasks' | 'audit'>, settle: Settle) =>
    (kind: TaskRequestKind, asked: AskedApproval, decidedBy: string): Promise<Denied> =>
        audit.within(async (note) => {
            await settle(asked, 'deny', decidedBy);
            if (!isOpen(asked.task)) throw new DomainError('TASK_RESOLVED');
            const { task, request } = asked;
            const moved = request ? await tasks.resumeAfterReview(task.id, request.requestedAt) : null;
            note({
                action: kind === 'submission' ? 'submission.denied' : 'extension.denied',
                target: taskTarget(task),
                ...(moved ? { change: { deadline: moved } } : {}),
            });
            return { newDeadline: moved?.to ?? null };
        });

export const createApprovalService = ({ tasks, members, rules, audit, requests }: Dependencies) => {
    const settle: Settle = async ({ request }, decision, decidedBy) => {
        if (request && !(await requests.decide(request.id, decision, decidedBy))) {
            throw new DomainError('REQUEST_DECIDED');
        }
    };

    return {
        find: findApproval({ tasks, requests }),

        approveSubmission: (asked: AskedApproval, decidedBy: string): Promise<SubmissionApproved> =>
            audit.within(async (note) => {
                const { task } = asked;
                await settle(asked, 'approve', decidedBy);
                const before = await members.findByDiscordId(task.discordUserId);
                const completed = await tasks.completeAndForgive(task.id);
                if (!completed) throw new DomainError('TASK_RESOLVED');
                note({ action: 'submission.approved', target: taskTarget(task) });
                const forgiven = before ? strikeChange(before.strikes, completed.strikes) : null;
                if (forgiven) note({ action: 'strike.forgiven', target: taskTarget(task), change: forgiven });
                return { strikes: completed.strikes, forgiven: forgiven !== null };
            }),

        approveExtension: (asked: AskedApproval, decidedBy: string): Promise<ExtensionApproved> =>
            audit.within(async (note) => {
                const { task } = asked;
                await settle(asked, 'approve', decidedBy);
                const extensionMs = resolveExtensionMs(task, rules());
                const updated = await tasks.extend(task.id, extensionMs, task);
                note({
                    action: 'extension.approved',
                    target: taskTarget(task),
                    change: { deadline: { from: task.deadline, to: updated.deadline } },
                });
                return { extensionMs, deadline: updated.deadline };
            }),

        deny: denyWith({ tasks, audit }, settle),
    };
};

export type ApprovalService = ReturnType<typeof createApprovalService>;
