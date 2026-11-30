import mongoose, { type Types } from 'mongoose';
import { API_SCOPES, type ApiScope } from '../../Utils/domain/apiKeys.ts';

export interface StoredApiKey {
    _id: Types.ObjectId;
    name: string;
    scopes: ApiScope[];
    hash: string;
    createdAt: Date;
    lastUsedAt: Date | null;
    revokedAt: Date | null;
}

const apiKeySchema = new mongoose.Schema<StoredApiKey>(
    {
        name: { type: String, required: true },
        scopes: { type: [{ type: String, enum: API_SCOPES }], required: true },
        hash: { type: String, required: true },
        createdAt: { type: Date, required: true },
        lastUsedAt: { type: Date, default: null },
        revokedAt: { type: Date, default: null },
    },
    { versionKey: false, strict: 'throw' },
);

export default mongoose.model<StoredApiKey>('ApiKey', apiKeySchema, 'apikeys');
