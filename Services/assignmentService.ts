import type { TaskRequest, TaskRequestRepository } from '../Utils/DBUtils/taskRequests.ts';
import type { HistoryFilters, MemberRepository, TaskRepository, TaskWithMember } from '../Utils/DBUtils/types.ts';
import { type AssignmentRequest, isCompleted, planAssignment, taskTitle } from '../Utils/domain/assignments.ts';
import { type AuditTrail, taskTarget } from '../Utils/domain/audit.ts';
import { DomainError } from '../Utils/domain/errors.ts';
import type { Member, RoleRules, Task } from '../Utils/domain/model.ts';
import { createOnce } from './taskSource.ts';

interface Dependencies {
    readonly tasks: Pick<
        TaskRepository,
        'create' | 'findBySource' | 'findByIdentifier' | 'remove' | 'countHistory' | 'pageHistory'
    >;
    readonly members: Pick<MemberRepository, 'findByDiscordId'>;
    readonly requests: Pick<TaskRequestRepository, 'closeForTasks'>;
    readonly rules: () => RoleRules;
    readonly audit: AuditTrail;
}

export interface AssignRequest extends AssignmentRequest {
    readonly discordId: string;
    readonly taskName?: string;
    readonly description?: string;
    readonly sourceId?: string;
}

export interface RemovedTask {
    readonly title: string;
    readonly closed: readonly TaskRequest[];
}

export interface HistoryPage {
    readonly tasks: readonly TaskWithMember[];
    readonly page: number;
    readonly totalPages: number;
    readonly total: number;
}

const HISTORY_PAGE_SIZE = 5;

const onboardedMember = async (members: Dependencies['members'], discordId: string): Promise<Member> => {
    const member = await members.findByDiscordId(discordId);
    if (!member) throw new DomainError('MEMBER_NOT_FOUND');
    if (member.isDeboarded) throw new DomainError('MEMBER_DEBOARDED');
    return member;
};

export const createAssignmentService = ({ tasks, members, requests, rules, audit }: Dependencies) => ({
    assign: ({ discordId, taskName = '', description = '', sourceId, ...request }: AssignRequest): Promise<Task> =>
        audit.within(async (note) => {
            const member = await onboardedMember(members, discordId);
            const plan = planAssignment(request, rules());
            const { value: task, replayed } = await createOnce(
                sourceId === undefined ? undefined : { id: sourceId },
                (id) => tasks.findBySource(id),
                () =>
                    tasks.create({
                        memberId: member.id,
                        discordUserId: member.discordId,
                        taskType: request.taskType,
                        taskName,
                        description,
                        ...plan,
                        ...(sourceId === undefined ? {} : { sourceId }),
                    }),
            );
            if (!replayed) {
                note({
                    action: 'task.assigned',
                    target: taskTarget(task),
                    change: { deadline: { to: task.deadline } },
                });
            }
            return task;
        }),

    remove: (discordId: string, identifier: string): Promise<RemovedTask> =>
        audit.within(async (note) => {
            const task = await tasks.findByIdentifier(discordId, identifier);
            if (!task) throw new DomainError('TASK_NOT_FOUND');
            const title = taskTitle(task);
            const outcome = isCompleted(task) ? 'completed' : await tasks.remove(task.id);
            if (outcome === 'completed') throw new DomainError('TASK_IS_PERMANENT', { title });
            if (outcome === 'missing') throw new DomainError('TASK_NOT_FOUND');
            note({ action: 'task.removed', target: taskTarget(task) });
            return { title, closed: await requests.closeForTasks([task.id]) };
        }),

    historyPage: async (filters: HistoryFilters, requestedPage: number): Promise<HistoryPage> => {
        const total = await tasks.countHistory(filters);
        const totalPages = Math.ceil(total / HISTORY_PAGE_SIZE);
        const page = Math.max(0, Math.min(requestedPage, totalPages - 1));
        const found = total === 0 ? [] : await tasks.pageHistory(filters, page * HISTORY_PAGE_SIZE, HISTORY_PAGE_SIZE);
        return { tasks: found, page, totalPages, total };
    },
});

export type AssignmentService = ReturnType<typeof createAssignmentService>;
