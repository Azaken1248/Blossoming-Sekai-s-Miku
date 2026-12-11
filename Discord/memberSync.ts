import { REST, Routes } from 'discord.js';
import { requiredVariable } from '../Config/variables.ts';
import { logger } from '../Runtime/logger.ts';
import { MEMBER_PAGE, memberDirectoryService, type RawGuildMember } from '../Services/index.ts';

export interface EventMember {
    readonly id: string;
    readonly guild: { readonly id: string };
    readonly nickname?: string | null;
    readonly user: {
        readonly username: string;
        readonly globalName?: string | null;
        readonly avatar?: string | null;
    };
    readonly roles: { readonly cache: { keys(): Iterable<string> } };
}

type Listener = (member: EventMember, after: EventMember) => unknown;

export interface MemberEvents {
    on(event: 'guildMemberAdd' | 'guildMemberUpdate' | 'guildMemberRemove', listener: Listener): unknown;
}

export interface MemberRest {
    get(route: `/${string}`, options: { readonly query: URLSearchParams }): Promise<unknown>;
}

export const rawMemberOf = (member: EventMember): RawGuildMember => ({
    user: {
        id: member.id,
        username: member.user.username,
        global_name: member.user.globalName ?? null,
        avatar: member.user.avatar ?? null,
    },
    nick: member.nickname ?? null,
    roles: [...member.roles.cache.keys()].filter((roleId) => roleId !== member.guild.id),
});

const quietly = (work: () => Promise<void>, discordId: string) =>
    work().catch((err: unknown) => {
        logger.warn({ event: 'members.record_failed', discordId, err });
    });

export const watchMembers = (client: MemberEvents, guildId: string): void => {
    const seen = (member: EventMember) =>
        member.guild.id === guildId
            ? quietly(() => memberDirectoryService.seen(rawMemberOf(member)), member.id)
            : undefined;
    client.on('guildMemberAdd', seen);
    client.on('guildMemberUpdate', (_before, after) => seen(after));
    client.on('guildMemberRemove', (member) =>
        member.guild.id === guildId ? quietly(() => memberDirectoryService.left(member.id), member.id) : undefined,
    );
};

const pageQuery = (after: string | null) => {
    const query = new URLSearchParams({ limit: String(MEMBER_PAGE) });
    if (after) query.set('after', after);
    return query;
};

export const syncMembers = async (
    guildId: string,
    rest: MemberRest = new REST({ version: '10' }).setToken(requiredVariable('BOT_TOKEN')),
): Promise<void> => {
    try {
        const summary = await memberDirectoryService.sync(
            async (after) =>
                (await rest.get(Routes.guildMembers(guildId), { query: pageQuery(after) })) as RawGuildMember[],
        );
        logger.info({ event: 'members.synced', ...summary });
    } catch (err) {
        logger.warn({ event: 'members.sync_failed', err });
    }
};
