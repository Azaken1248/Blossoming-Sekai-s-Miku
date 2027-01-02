import mongoose, { type Types } from 'mongoose';
import { withExtended } from '../../Utils/domain/extensions.ts';

export interface StoredTask {
    _id: Types.ObjectId;
    userId: Types.ObjectId;
    discordUserId: string;
    roleCategoryId: string;
    roleName?: string | undefined;
    taskType: string;
    taskName?: string | undefined;
    description?: string | undefined;
    assignedAt?: Date | undefined;
    deadline: Date | null;
    pausedAt?: Date | null | undefined;
    durationMs?: number | undefined;
    extensionCount?: number | undefined;
    customExtension?: number | null | undefined;
    submissionChannelId?: string | null | undefined;
    firstReminderSent?: boolean | undefined;
    finalReminderSent?: boolean | undefined;
    reviewTopUpUsed?: boolean | undefined;
    status?: 'PENDING' | 'COMPLETED' | 'LATE' | 'EXCUSED' | undefined;
    completedAt?: Date | null | undefined;
    lateNotice?: boolean | undefined;
    lateStrikes?: number | undefined;
    lateStrikeAdded?: boolean | undefined;
    lateNoticePosted?: boolean | undefined;
    sourceId?: string | undefined;
    sourceHash?: string | undefined;
    createdAt?: Date | undefined;
    updatedAt?: Date | undefined;
}

const assignmentSchema = new mongoose.Schema<StoredTask>(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            required: true,
            ref: 'User',
        },
        discordUserId: {
            type: String,
            required: true,
        },
        roleCategoryId: {
            type: String,
            required: true,
        },
        roleName: {
            type: String,
            required: true,
        },
        taskType: {
            type: String,
            required: true,
        },
        taskName: {
            type: String,
            default: '',
        },
        description: {
            type: String,
            default: '',
        },
        assignedAt: {
            type: Date,
            default: Date.now,
        },
        deadline: {
            type: Date,
            default: null,
        },
        pausedAt: {
            type: Date,
            default: null,
        },
        durationMs: Number,
        extensionCount: {
            type: Number,
            default: 0,
        },
        customExtension: {
            type: Number,
            default: null,
        },
        submissionChannelId: {
            type: String,
            default: null,
        },
        firstReminderSent: {
            type: Boolean,
            default: false,
        },
        finalReminderSent: {
            type: Boolean,
            default: false,
        },
        status: {
            type: String,
            default: 'PENDING',
            enum: ['PENDING', 'COMPLETED', 'LATE', 'EXCUSED'],
        },
        completedAt: {
            type: Date,
            default: null,
        },
        reviewTopUpUsed: Boolean,
        lateNotice: Boolean,
        lateStrikes: Number,
        lateStrikeAdded: Boolean,
        lateNoticePosted: Boolean,
        sourceId: { type: String, select: false },
        sourceHash: { type: String, select: false },
    },
    { timestamps: true, toJSON: { transform: (_document, stored) => withExtended(stored) } },
);

assignmentSchema.index({ status: 1, deadline: 1, _id: 1 });
assignmentSchema.index({ discordUserId: 1, status: 1, completedAt: -1, deadline: -1 });
assignmentSchema.index({ assignedAt: -1, _id: 1 });
assignmentSchema.index({ discordUserId: 1, assignedAt: -1, _id: 1 });
assignmentSchema.index({ roleName: 1, status: 1 });
assignmentSchema.index({ lateNotice: 1, _id: 1 }, { partialFilterExpression: { lateNotice: true } });
assignmentSchema.index({ sourceId: 1 }, { unique: true, partialFilterExpression: { sourceId: { $exists: true } } });

export default mongoose.model<StoredTask>('Assignment', assignmentSchema);
