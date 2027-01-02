import type { StoredTaskRequest } from '../../DB/Schemas/taskRequest.ts';
import { isObjectIdText } from '../domain/ids.ts';
import type { Limits, Task } from '../domain/model.ts';
import { TASK_REQUEST_KINDS, type TaskRequestKind } from '../domain/requests.ts';
import { createTaskRequestOutcomes } from './taskRequestOutcomes.ts';
import {
    type NewTaskRequest,
    type OpenedRequest,
    type TaskRequest,
    type TaskRequestDependencies,
    toRequest,
} from './taskRequestRecords.ts';

export type { OpenedRequest, TaskRequest } from './taskRequestRecords.ts';

const DUPLICATE_KEY = 11000;

const isDuplicate = (error: unknown): boolean => (error as { readonly code?: unknown } | null)?.code === DUPLICATE_KEY;

const unanswered = (now: Date, { requestLifetimeMs }: Limits) =>
    ({ status: 'pending', requestedAt: { $lt: new Date(now.getTime() - requestLifetimeMs) } }) as const;

const createReads = ({ requests, clock, limits }: TaskRequestDependencies) => ({
    find: async (kind: TaskRequestKind, id: string): Promise<TaskRequest | null> => {
        const stored = isObjectIdText(id) ? await requests.findOne({ _id: id, kind }).lean<StoredTaskRequest>() : null;
        return stored ? toRequest(stored) : null;
    },

    latestFor: async (
        kind: TaskRequestKind,
        { id, discordUserId }: Pick<Task, 'id' | 'discordUserId'>,
    ): Promise<TaskRequest | null> => {
        const stored = await requests
            .findOne({ discordId: discordUserId, kind, taskId: id })
            .sort({ requestedAt: -1, _id: -1 })
            .lean<StoredTaskRequest>();
        return stored ? toRequest(stored) : null;
    },

    waitingFor: async (taskIds: readonly string[]): Promise<TaskRequest[]> => {
        const waiting = { kind: { $in: TASK_REQUEST_KINDS }, taskId: { $in: taskIds }, status: 'pending' } as const;
        return (await requests.find(waiting).lean<StoredTaskRequest[]>()).map(toRequest);
    },

    listUnanswered: async (): Promise<TaskRequest[]> => {
        const stored = await requests
            .find({ kind: { $in: TASK_REQUEST_KINDS }, ...unanswered(clock.now(), limits()) })
            .sort({ _id: 1 })
            .lean<StoredTaskRequest[]>();
        return stored.map(toRequest);
    },

    unansweredFor: async (kind: TaskRequestKind, taskId: string): Promise<TaskRequest | null> => {
        const stored = await requests
            .findOne({ kind, taskId, ...unanswered(clock.now(), limits()) })
            .lean<StoredTaskRequest>();
        return stored ? toRequest(stored) : null;
    },

    forMember: async (discordId: string, limit: number): Promise<TaskRequest[]> => {
        const stored = await requests
            .find({ discordId })
            .sort({ requestedAt: -1, _id: -1 })
            .limit(limit)
            .lean<StoredTaskRequest[]>();
        return stored.map(toRequest);
    },
});

export const createTaskRequestRepository = ({ requests, clock, limits }: TaskRequestDependencies) => {
    const pendingFor = (kind: TaskRequestKind, taskId: string) =>
        requests.findOne({ kind, taskId, status: 'pending' }).lean<StoredTaskRequest>();

    return {
        ...createReads({ requests, clock, limits }),
        ...createTaskRequestOutcomes({ requests, clock }),

        open: async (request: NewTaskRequest): Promise<OpenedRequest> => {
            const now = clock.now();
            await requests.updateMany(
                { kind: request.kind, taskId: request.taskId, ...unanswered(now, limits()) },
                { $set: { status: 'expired' } },
            );
            try {
                const created = await requests.create({ ...request, requestedAt: now, status: 'pending' });
                return { request: toRequest(created.toObject()), created: true };
            } catch (error) {
                const existing = isDuplicate(error) ? await pendingFor(request.kind, request.taskId) : null;
                if (!existing) throw error;
                return { request: toRequest(existing), created: false };
            }
        },

        withdraw: async (id: string): Promise<void> => {
            await requests.deleteOne({ _id: id, status: 'pending' });
        },
    };
};

export type TaskRequestRepository = ReturnType<typeof createTaskRequestRepository>;
