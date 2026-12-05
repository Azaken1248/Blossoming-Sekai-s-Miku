import mongoose from 'mongoose';

export interface StoredLease {
    _id: string;
    owner: string;
    expiresAt: Date;
}

const leaseSchema = new mongoose.Schema<StoredLease>(
    {
        _id: { type: String, required: true },
        owner: { type: String, required: true },
        expiresAt: { type: Date, required: true },
    },
    { versionKey: false },
);

export default mongoose.model<StoredLease>('Lease', leaseSchema);
