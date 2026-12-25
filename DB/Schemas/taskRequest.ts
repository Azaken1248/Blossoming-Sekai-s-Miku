import mongoose, { type Types } from 'mongoose';
import {
    STORED_REQUEST_STATUSES,
    TASK_REQUEST_KINDS,
    type StoredRequestStatus,
    type TaskRequestKind,
} from '../../Utils/domain/requests.ts';

export interface StoredTaskRequest {
    _id: Types.ObjectId;
    kind: TaskRequestKind;
    taskId: string;
    discordId: string;
    requestedBy: string;
    reason: string | null;
    channelId: string | null;
    requestedAt: Date;
    status: StoredRequestStatus;
    decidedBy?: string;
    decidedAt?: Date;
    messageId?: string;
}

const taskRequestSchema = new mongoose.Schema<StoredTaskRequest>(
    {
        kind: { type: String, required: true, enum: TASK_REQUEST_KINDS },
        taskId: { type: String, required: true },
        discordId: { type: String, required: true },
        requestedBy: { type: String, required: true },
        reason: { type: String, default: null },
        channelId: { type: String, default: null },
        requestedAt: { type: Date, required: true },
        status: { type: String, required: true, enum: STORED_REQUEST_STATUSES },
        decidedBy: String,
        decidedAt: Date,
        messageId: String,
    },
    { versionKey: false, strict: 'throw' },
);

taskRequestSchema.index({ discordId: 1, requestedAt: -1 });
taskRequestSchema.index(
    { kind: 1, taskId: 1 },
    { unique: true, partialFilterExpression: { status: 'pending' }, name: 'one_pending_per_task' },
);

export default mongoose.model<StoredTaskRequest>('TaskRequest', taskRequestSchema, 'taskrequests');
