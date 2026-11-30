import mongoose, { type Types } from 'mongoose';
import { HIATUS_REQUEST_STATUSES, type HiatusRequestStatus } from '../../Utils/domain/model.ts';

export interface StoredHiatusRequest {
    _id: Types.ObjectId;
    discordId: string;
    reason: string;
    channelId: string | null;
    requestedAt: Date;
    status: HiatusRequestStatus;
    decidedBy?: string;
    decidedAt?: Date;
}

const hiatusRequestSchema = new mongoose.Schema<StoredHiatusRequest>(
    {
        discordId: { type: String, required: true },
        reason: { type: String, required: true },
        channelId: { type: String, default: null },
        requestedAt: { type: Date, required: true },
        status: { type: String, required: true, enum: HIATUS_REQUEST_STATUSES },
        decidedBy: String,
        decidedAt: Date,
    },
    { versionKey: false, strict: 'throw' },
);

hiatusRequestSchema.index({ discordId: 1, requestedAt: -1 });

export default mongoose.model<StoredHiatusRequest>('HiatusRequest', hiatusRequestSchema);
