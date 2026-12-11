import type { Model } from 'mongoose';
import type { StoredMember } from '../../DB/Schemas/user.ts';
import { searchGramsOf } from '../domain/search.ts';

export interface DiscordProfile {
    readonly discordId: string;
    readonly displayName: string | null;
    readonly names: readonly string[];
    readonly avatar: string | null;
    readonly roleIds: readonly string[];
}

export interface MemberDirectory {
    present(profiles: readonly DiscordProfile[], at: Date): Promise<number>;
    left(discordId: string, at: Date): Promise<void>;
    leftUnlessSeenSince(since: Date, at: Date): Promise<number>;
}

const presence = ({ discordId, displayName, names, avatar, roleIds }: DiscordProfile, at: Date) => ({
    updateOne: {
        filter: { discordId },
        update: {
            $set: {
                discord: {
                    displayName,
                    names: [...names],
                    avatar,
                    roleIds: [...roleIds],
                    inGuild: true,
                    syncedAt: at,
                },
                discordNameGrams: searchGramsOf(...names),
            },
        },
    },
});

export const createMemberDirectory = ({ members }: { readonly members: Model<StoredMember> }): MemberDirectory => ({
    present: async (profiles, at) => {
        if (profiles.length === 0) return 0;
        const { matchedCount } = await members.bulkWrite(
            profiles.map((profile) => presence(profile, at)),
            { ordered: false },
        );
        return matchedCount;
    },
    left: async (discordId, at) => {
        await members.updateOne({ discordId }, { $set: { 'discord.inGuild': false, 'discord.syncedAt': at } });
    },
    leftUnlessSeenSince: async (since, at) => {
        const { modifiedCount } = await members.updateMany(
            { 'discord.inGuild': { $ne: false }, 'discord.syncedAt': { $not: { $gte: since } } },
            { $set: { 'discord.inGuild': false, 'discord.syncedAt': at } },
        );
        return modifiedCount;
    },
});
