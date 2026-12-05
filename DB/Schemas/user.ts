import mongoose, { type Types } from 'mongoose';
import { DEFAULT_VISIBILITY, VISIBILITIES, type Visibility } from '../../Utils/domain/access.ts';

export interface DiscordSnapshot {
    displayName: string | null;
    avatar: string | null;
    roleIds: string[];
    inGuild: boolean;
    syncedAt: Date;
}

export interface StoredMember {
    _id: Types.ObjectId;
    discordId: string;
    username?: string | null | undefined;
    strikes?: number | undefined;
    isOnHiatus?: boolean | undefined;
    isDeboarded?: boolean | undefined;
    deboarded_statusMessage?: string | undefined;
    roles?: string[] | undefined;
    joinedAt?: Date | undefined;
    deboarded_at?: Date | null | undefined;
    assignments?: Types.ObjectId[] | undefined;
    cardImage?: string | null | undefined;
    profileVisibility?: Visibility | undefined;
    discord?: DiscordSnapshot | undefined;
}

export const DEFAULT_DEBOARDED_MESSAGE = '✨ ~Scouted in a different SEKAI~ ✨';

const discordSnapshotSchema = new mongoose.Schema<DiscordSnapshot>(
    {
        displayName: { type: String, default: null },
        avatar: { type: String, default: null },
        roleIds: [String],
        inGuild: { type: Boolean, required: true },
        syncedAt: { type: Date, required: true },
    },
    { _id: false },
);

const userSchema = new mongoose.Schema<StoredMember>({
    discordId: {
        type: String,
        required: true,
        unique: true,
    },
    username: String,
    strikes: {
        type: Number,
        default: 0,
        min: 0,
        max: 3,
    },
    isOnHiatus: {
        type: Boolean,
        default: false,
    },
    isDeboarded: {
        type: Boolean,
        default: false,
    },
    deboarded_statusMessage: {
        type: String,
        default: DEFAULT_DEBOARDED_MESSAGE,
    },
    roles: [String],
    joinedAt: {
        type: Date,
        default: Date.now,
    },
    deboarded_at: {
        type: Date,
        default: null,
    },
    assignments: [
        {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Assignment',
        },
    ],
    cardImage: {
        type: String,
        default: null,
    },
    profileVisibility: {
        type: String,
        enum: VISIBILITIES,
        default: DEFAULT_VISIBILITY,
    },
    discord: { type: discordSnapshotSchema, default: undefined },
});

userSchema.index({ joinedAt: -1, _id: 1 });
userSchema.index({ strikes: -1 });

export default mongoose.model<StoredMember>('User', userSchema);
