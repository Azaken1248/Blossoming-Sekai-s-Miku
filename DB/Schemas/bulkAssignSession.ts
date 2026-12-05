import mongoose from 'mongoose';
import type { BulkAssignRequest } from '../../Utils/DBUtils/bulkAssignSessions.ts';

export interface StoredBulkAssignSession {
    _id: string;
    authorId: string;
    request: BulkAssignRequest;
    expiresAt: Date;
}

const bulkAssignSessionSchema = new mongoose.Schema<StoredBulkAssignSession>(
    {
        _id: { type: String, required: true },
        authorId: { type: String, required: true },
        request: { type: mongoose.Schema.Types.Mixed, required: true },
        expiresAt: { type: Date, required: true },
    },
    { versionKey: false },
);

bulkAssignSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model<StoredBulkAssignSession>('BulkAssignSession', bulkAssignSessionSchema);
