import { say } from '../../Config/lines.ts';
import mongoose, { type Types } from 'mongoose';
import { DEFAULT_VISIBILITY, VISIBILITIES, type Visibility } from '../../Utils/domain/access.ts';
import { searchGramsOf } from '../../Utils/domain/search.ts';

export interface DiscordSnapshot {
    displayName: string | null;
    names?: string[] | undefined;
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
    deboardedMessage?: string | undefined;
    roles?: string[] | undefined;
    joinedAt?: Date | undefined;
    deboardedAt?: Date | null | undefined;
    cardImage?: string | null | undefined;
    profileVisibility?: Visibility | undefined;
    discord?: DiscordSnapshot | undefined;
    searchGrams?: string[] | undefined;
    discordNameGrams?: string[] | undefined;
    createdAt?: Date | undefined;
    updatedAt?: Date | undefined;
}

export const DEFAULT_DEBOARDED_MESSAGE = say('member.farewell');

const discordSnapshotSchema = new mongoose.Schema<DiscordSnapshot>(
    {
        displayName: { type: String, default: null },
        names: { type: [String], default: undefined },
        avatar: { type: String, default: null },
        roleIds: [String],
        inGuild: { type: Boolean, required: true },
        syncedAt: { type: Date, required: true },
    },
    { _id: false },
);

const userSchema = new mongoose.Schema<StoredMember>(
    {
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
        deboardedMessage: {
            type: String,
            default: DEFAULT_DEBOARDED_MESSAGE,
        },
        roles: [String],
        joinedAt: {
            type: Date,
            default: Date.now,
        },
        deboardedAt: {
            type: Date,
            default: null,
        },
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
        searchGrams: { type: [String], default: undefined, select: false },
        discordNameGrams: { type: [String], default: undefined, select: false },
    },
    { timestamps: true },
);

userSchema.index({ joinedAt: -1, _id: 1 });
userSchema.index({ strikes: -1, _id: 1 });
userSchema.index({ searchGrams: 1, joinedAt: -1, _id: 1 });
userSchema.index({ discordNameGrams: 1, joinedAt: -1, _id: 1 });

userSchema.pre('save', function setSearchGrams() {
    if (this.isNew || this.isModified('username') || this.isModified('discordId'))
        this.searchGrams = searchGramsOf(this.discordId, this.username);
});

export default mongoose.model<StoredMember>('User', userSchema);
