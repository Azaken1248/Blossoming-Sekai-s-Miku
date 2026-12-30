import type { ActivityEvent, ActivityRequest, ActivityTask } from '../Utils/DBUtils/activityRecords.ts';
import type { AuditAction } from '../Utils/domain/audit.ts';
import { isOpen } from '../Utils/domain/assignments.ts';
import { pageFrom, type PageRequest, type Paged } from '../Utils/domain/cursor.ts';
import { historyActions, type HistoryType } from '../Utils/domain/history.ts';
import { memberStats, type MemberStats } from '../Utils/domain/memberStats.ts';
import type { Limits, TaskStatus } from '../Utils/domain/model.ts';
import type { TaskGroup } from '../Utils/domain/taskGroups.ts';
import { requestState, type RequestState } from '../Utils/domain/requests.ts';

export const REQUESTS_SHOWN = 50;
export const TASK_SORT = '-assignedAt';
export const HISTORY_SORT = '-at';

export interface ActivityRecords {
    readonly taskGroups: (discordId: string) => Promise<TaskGroup[]>;
    readonly pageMemberTasks: (
        discordId: string,
        status: TaskStatus | undefined,
        page: PageRequest,
    ) => Promise<ActivityTask[]>;
    readonly tasksByIds: (ids: readonly string[]) => Promise<ActivityTask[]>;
    readonly pageHistory: (
        discordId: string,
        actions: readonly AuditAction[],
        page: PageRequest,
    ) => Promise<ActivityEvent[]>;
    readonly memberRequests: (discordId: string, limit: number) => Promise<ActivityRequest[]>;
}

interface Dependencies {
    readonly records: ActivityRecords;
    readonly clock: { readonly now: () => Date };
    readonly limits: () => Limits;
}

export interface PageInput {
    readonly limit: number;
    readonly cursor?: string | undefined;
}

export interface RequestView {
    readonly id: string;
    readonly kind: ActivityRequest['kind'];
    readonly state: RequestState;
    readonly reason: string | null;
    readonly requestedAt: Date;
    readonly decidedAt: Date | null;
    readonly task: Pick<ActivityTask, '_id' | 'taskName' | 'taskType' | 'roleName' | 'status'> | null;
}

const taskSummary = ({ _id, taskName, taskType, roleName, status }: ActivityTask): RequestView['task'] => ({
    _id,
    taskName,
    taskType,
    roleName,
    status,
});

const newestFirst = (left: RequestView, right: RequestView) => right.requestedAt.getTime() - left.requestedAt.getTime();

export const createActivityService = ({ records, clock, limits }: Dependencies) => ({
    stats: async (discordId: string): Promise<MemberStats> =>
        memberStats(await records.taskGroups(discordId), clock.now()),

    tasksPage: async (
        discordId: string,
        status: TaskStatus | undefined,
        { limit, cursor }: PageInput,
    ): Promise<Paged<ActivityTask>> => {
        const page: PageRequest = { sort: TASK_SORT, limit, cursor };
        return pageFrom(await records.pageMemberTasks(discordId, status, page), page);
    },

    historyPage: async (
        discordId: string,
        type: HistoryType,
        { limit, cursor }: PageInput,
    ): Promise<Paged<ActivityEvent>> => {
        const page: PageRequest = { sort: HISTORY_SORT, limit, cursor };
        return pageFrom(await records.pageHistory(discordId, historyActions(type), page), page);
    },

    requests: async (discordId: string): Promise<RequestView[]> => {
        const requests = await records.memberRequests(discordId, REQUESTS_SHOWN);
        const ids = [...new Set(requests.flatMap(({ taskId }) => (taskId ? [taskId] : [])))];
        const tasks = new Map((await records.tasksByIds(ids)).map((task) => [task._id, task]));
        const now = clock.now();
        const { requestLifetimeMs } = limits();
        return requests
            .map(({ id, kind, taskId, reason, requestedAt, status, decidedAt }) => {
                const task = taskId ? (tasks.get(taskId) ?? null) : null;
                const taskOpen = taskId === null || (task !== null && isOpen(task));
                return {
                    id,
                    kind,
                    state: requestState({ status, requestedAt, taskOpen }, now, requestLifetimeMs),
                    reason,
                    requestedAt,
                    decidedAt,
                    task: task ? taskSummary(task) : null,
                };
            })
            .sort(newestFirst)
            .slice(0, REQUESTS_SHOWN);
    },
});

export type ActivityService = ReturnType<typeof createActivityService>;
