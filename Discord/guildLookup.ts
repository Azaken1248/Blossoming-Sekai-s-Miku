import type { GuildLookup, GuildPerson } from '../Services/index.ts';
import type { GuildPort, MemberPort } from './ports.ts';

const EVERYONE = '@everyone';
export const CARD_AVATAR = { extension: 'png', forceStatic: true, size: 256 } as const;

const personOf = (member: MemberPort): GuildPerson => ({
    displayName: member.displayName ?? null,
    avatarUrl: member.displayAvatarURL?.(CARD_AVATAR) ?? null,
    roleNames: [...member.roles.cache.values()].flatMap(({ name }) => (name && name !== EVERYONE ? [name] : [])),
});

export const guildLookupOf = (guild: GuildPort): GuildLookup => {
    const find = async (discordId: string) => {
        const member = await guild.members.fetch(discordId).catch(() => null);
        return member ? personOf(member) : null;
    };
    return {
        avatar: async (discordId) => ({ avatarUrl: (await find(discordId))?.avatarUrl ?? null }),
        everyone: () => Promise.resolve(null),
        find,
    };
};
