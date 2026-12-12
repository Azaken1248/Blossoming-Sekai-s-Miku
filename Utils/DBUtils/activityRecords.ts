import { isExtended } from '../domain/extensions.ts';
import Assignment, { type StoredTask } from '../../DB/Schemas/assignment.ts';
import AuditEvent, { type StoredAuditEvent } from '../../DB/Schemas/auditEvent.ts';
import HiatusRequest, { type StoredHiatusRequest } from '../../DB/Schemas/hiatusRequest.ts';
import TaskRequest, { type StoredTaskRequest } from '../../DB/Schemas/taskRequest.ts';
import type { AuditAction } from '../domain/audit.ts';
import { cursorFilter, sortWithId, type PageRequest } from '../domain/cursor.ts';
import { isObjectIdText } from '../domain/ids.ts';
import { TASK_STATUS, type TaskStatus } from '../domain/model.ts';
import type { TaskGroup } from '../domain/taskGroups.ts';

export type ActivityTask = {
    readonly _id: string;
    readonly taskName: string;
    readonly taskType: string;
    readonly roleName: string;
    readonly status: TaskStatus;
    readonly assignedAt: Date | null;
    readonly deadline: Date | null;
    readonly completedAt: Date | null;
    readonly extensionCount: number;
    readonly hasExtended: boolean;
};

export type ActivityEvent = {
    readonly _id: string;
    readonly at: Date;
    readonly action: string;
    readonly reason: string | null;
    readonly change: Readonly<Record<string, unknown>> | null;
    readonly taskId: string | null;
    readonly taskTitle: string | null;
};

export interface ActivityRequest {
    readonly id: string;
    readonly kind: 'submission' | 'extension' | 'hiatus';
    readonly taskId: string | null;
    readonly reason: string | null;
    readonly requestedAt: Date;
    readonly status: StoredTaskRequest['status'];
    readonly decidedAt: Date | null;
}

const TASK_FIELDS = 'taskName taskType roleName status assignedAt deadline completedAt extensionCount';

const toTask = (stored: StoredTask): ActivityTask => ({
    _id: stored._id.toString(),
    taskName: stored.taskName ?? '',
    taskType: stored.taskType,
    roleName: stored.roleName ?? '',
    status: stored.status ?? TASK_STATUS.Pending,
    assignedAt: stored.assignedAt ?? null,
    deadline: stored.deadline ?? null,
    completedAt: stored.completedAt ?? null,
    extensionCount: stored.extensionCount ?? 0,
    hasExtended: isExtended(stored.extensionCount),
});

const toEvent = (stored: StoredAuditEvent): ActivityEvent => ({
    _id: stored._id.toString(),
    at: stored.at,
    action: stored.action,
    reason: stored.reason ?? null,
    change: stored.change ?? null,
    taskId: stored.target.taskId ?? null,
    taskTitle: stored.target.taskTitle ?? null,
});

interface StoredGroup {
    readonly _id: {
        readonly status?: string | null;
        readonly roleName?: string | null;
        readonly month: string | null;
        readonly onTime: boolean | null;
    };
    readonly count: number;
    readonly extensions: number;
    readonly first: { toString(): string };
}

const IS_COMPLETED = { $ifNull: ['$completedAt', false] };

export const taskGroups = async (discordId: string): Promise<TaskGroup[]> =>
    (
        await Assignment.aggregate<StoredGroup>([
            { $match: { discordUserId: discordId } },
            {
                $group: {
                    _id: {
                        status: '$status',
                        roleName: '$roleName',
                        month: {
                            $cond: [IS_COMPLETED, { $dateToString: { format: '%Y-%m', date: '$completedAt' } }, null],
                        },
                        onTime: { $cond: [IS_COMPLETED, { $lte: ['$completedAt', '$deadline'] }, null] },
                    },
                    count: { $sum: 1 },
                    extensions: { $sum: { $ifNull: ['$extensionCount', 0] } },
                    first: { $min: '$_id' },
                },
            },
        ])
    ).map(({ _id, count, extensions, first }) => ({
        status: _id.status ?? null,
        roleName: _id.roleName ?? null,
        month: _id.month,
        onTime: _id.onTime,
        count,
        extensions,
        first: first.toString(),
    }));

export const pageMemberTasks = async (
    discordId: string,
    status: TaskStatus | undefined,
    page: PageRequest,
): Promise<ActivityTask[]> => {
    const match = status ? { discordUserId: discordId, status } : { discordUserId: discordId };
    const stored = await Assignment.find({ $and: [match, cursorFilter(page)] })
        .sort(sortWithId(page.sort))
        .limit(page.limit + 1)
        .select(TASK_FIELDS)
        .lean<StoredTask[]>();
    return stored.map(toTask);
};

export const tasksByIds = async (ids: readonly string[]): Promise<ActivityTask[]> =>
    (
        await Assignment.find({ _id: { $in: ids.filter(isObjectIdText) } })
            .select(TASK_FIELDS)
            .lean<StoredTask[]>()
    ).map(toTask);

export const pageHistory = async (
    discordId: string,
    actions: readonly AuditAction[],
    page: PageRequest,
): Promise<ActivityEvent[]> => {
    const stored = await AuditEvent.find({
        $and: [{ 'target.discordId': discordId, action: { $in: actions } }, cursorFilter(page)],
    })
        .sort(sortWithId(page.sort))
        .limit(page.limit + 1)
        .select('at action reason change target')
        .lean<StoredAuditEvent[]>();
    return stored.map(toEvent);
};

export const memberRequests = async (discordId: string, limit: number): Promise<ActivityRequest[]> => {
    const newest = { requestedAt: -1, _id: -1 } as const;
    const [tasks, hiatus] = await Promise.all([
        TaskRequest.find({ discordId }).sort(newest).limit(limit).lean<StoredTaskRequest[]>(),
        HiatusRequest.find({ discordId }).sort(newest).limit(limit).lean<StoredHiatusRequest[]>(),
    ]);
    return [
        ...tasks.map((stored) => ({
            id: stored._id.toString(),
            kind: stored.kind,
            taskId: stored.taskId,
            reason: stored.reason,
            requestedAt: stored.requestedAt,
            status: stored.status,
            decidedAt: stored.decidedAt ?? null,
        })),
        ...hiatus.map((stored) => ({
            id: stored._id.toString(),
            kind: 'hiatus' as const,
            taskId: null,
            reason: stored.reason,
            requestedAt: stored.requestedAt,
            status: stored.status,
            decidedAt: stored.decidedAt ?? null,
        })),
    ];
};
