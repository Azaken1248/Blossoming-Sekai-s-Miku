import type { Model } from 'mongoose';
import type { StoredTaskRequest } from '../../DB/Schemas/taskRequest.ts';
import type { HiatusDecision } from '../domain/model.ts';
import type { StoredRequestStatus, TaskRequestKind } from '../domain/requests.ts';
import type { Clock } from './types.ts';

const DUPLICATE_KEY = 11000;

export interface TaskRequest {
    readonly id: string;
    readonly kind: TaskRequestKind;
    readonly taskId: string;
    readonly discordId: string;
    readonly requestedBy: string;
    readonly reason: string | null;
    readonly channelId: string | null;
    readonly requestedAt: Date;
    readonly status: StoredRequestStatus;
    readonly decidedBy: string | null;
    readonly decidedAt: Date | null;
}

export interface NewTaskRequest {
    readonly kind: TaskRequestKind;
    readonly taskId: string;
    readonly discordId: string;
    readonly requestedBy: string;
    readonly reason: string | null;
    readonly channelId: string | null;
}

interface Dependencies {
    readonly requests: Model<StoredTaskRequest>;
    readonly clock: Clock;
}

const toRequest = (stored: StoredTaskRequest): TaskRequest => ({
    id: stored._id.toString(),
    kind: stored.kind,
    taskId: stored.taskId,
    discordId: stored.discordId,
    requestedBy: stored.requestedBy,
    reason: stored.reason,
    channelId: stored.channelId,
    requestedAt: stored.requestedAt,
    status: stored.status,
    decidedBy: stored.decidedBy ?? null,
    decidedAt: stored.decidedAt ?? null,
});

const DECIDED_AS = { approve: 'approved', deny: 'denied' } as const;

const isDuplicate = (error: unknown): boolean => (error as { readonly code?: unknown } | null)?.code === DUPLICATE_KEY;

export const createTaskRequestRepository = ({ requests, clock }: Dependencies) => {
    const pendingFor = (kind: TaskRequestKind, taskId: string) =>
        requests.findOne({ kind, taskId, status: 'pending' }).lean<StoredTaskRequest>();

    return {
        open: async (
            request: NewTaskRequest,
        ): Promise<{ readonly request: TaskRequest; readonly created: boolean }> => {
            try {
                const created = await requests.create({ ...request, requestedAt: clock.now(), status: 'pending' });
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

        decide: async (
            kind: TaskRequestKind,
            taskId: string,
            decision: HiatusDecision,
            decidedBy: string,
        ): Promise<TaskRequest | null> => {
            const stored = await requests
                .findOneAndUpdate(
                    { kind, taskId, status: 'pending' },
                    { $set: { status: DECIDED_AS[decision], decidedBy, decidedAt: clock.now() } },
                    { returnDocument: 'after' },
                )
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
    };
};

export type TaskRequestRepository = ReturnType<typeof createTaskRequestRepository>;
