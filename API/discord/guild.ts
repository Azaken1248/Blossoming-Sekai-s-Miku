import type { DiscordAvatar, GuildPerson, GuildLookup } from '../../Services/profileService.ts';
import {
    avatarUrl,
    discordRest,
    readDiscordAuth,
    type DiscordAuth,
    type DiscordRest,
    type GuildMember,
} from './rest.ts';

const EVERYONE = '@everyone';

const roleNamesOf = (roleIds: readonly string[] | undefined, roles: ReadonlyMap<string, string>): string[] =>
    (roleIds ?? []).flatMap((roleId) => {
        const name = roles.get(roleId);
        return name && name !== EVERYONE ? [name] : [];
    });

const personOf = (member: GuildMember, roles: ReadonlyMap<string, string>): GuildPerson => ({
    displayName: member.user?.global_name || member.user?.username || null,
    avatarUrl: avatarUrl(member.user?.id, member.user?.avatar),
    roleNames: roleNamesOf(member.roles, roles),
});

export const createGuildLookup = (rest: DiscordRest, readAuth: () => DiscordAuth): GuildLookup => {
    const memberOf = async (discordId: string) => {
        const { botToken, guildId } = readAuth();
        if (!botToken || !guildId) return null;
        const status = await rest.cachedMember(guildId, discordId, botToken);
        return status.state === 'found' ? { member: status.member, guildId, botToken } : null;
    };

    const avatar = async (discordId: string, botToken: string): Promise<DiscordAvatar> => {
        const found = await memberOf(discordId);
        if (found) return { avatarUrl: avatarUrl(discordId, found.member.user?.avatar) };
        const user = await rest.user(discordId, botToken);
        return { avatarUrl: avatarUrl(discordId, user?.avatar) };
    };

    return {
        avatar: async (discordId) => {
            const { botToken } = readAuth();
            if (!botToken) return { avatarUrl: null };
            try {
                return await avatar(discordId, botToken);
            } catch {
                return { avatarUrl: null };
            }
        },

        roles: async () => {
            const { botToken, guildId } = readAuth();
            if (!botToken || !guildId) return null;
            return rest.roleNames(guildId, botToken);
        },

        find: async (discordId) => {
            const found = await memberOf(discordId);
            if (!found) return null;
            return personOf(found.member, await rest.roleNames(found.guildId, found.botToken));
        },
    };
};

export const guildLookup = createGuildLookup(discordRest, readDiscordAuth);
