import type { Limits } from '../domain/model.ts';
import type { Model } from 'mongoose';
import type { StoredTaskRequest } from '../../DB/Schemas/taskRequest.ts';
import type { StoredRequestStatus, TaskRequestKind } from '../domain/requests.ts';
import type { Clock } from './types.ts';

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
    readonly messageId: string | null;
}

export interface OpenedRequest {
    readonly request: TaskRequest;
    readonly created: boolean;
}

export interface NewTaskRequest {
    readonly kind: TaskRequestKind;
    readonly taskId: string;
    readonly discordId: string;
    readonly requestedBy: string;
    readonly reason: string | null;
    readonly channelId: string | null;
}

export interface TaskRequestDependencies {
    readonly requests: Model<StoredTaskRequest>;
    readonly clock: Clock;
    readonly limits: () => Limits;
}

export const toRequest = (stored: StoredTaskRequest): TaskRequest => ({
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
    messageId: stored.messageId ?? null,
});
