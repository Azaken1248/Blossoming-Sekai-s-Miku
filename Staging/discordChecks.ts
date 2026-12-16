import { PermissionFlagsBits, Routes } from 'discord.js';
import { crewRoleIdsOf, type GuildSettings } from '../Config/guildSettings.ts';
import { type CommandShape, sameCommands } from '../Discord/commandSync.ts';
import { commandDefinitions } from '../Discord/definitions.ts';
import { type Check, expect } from './checks.ts';

export type DiscordGet = (route: `/${string}`) => Promise<unknown>;

interface Role {
    readonly id: string;
    readonly name: string;
    readonly position: number;
    readonly permissions: string;
}

interface Overwrite {
    readonly id: string;
    readonly allow: string;
    readonly deny: string;
}

interface Channel {
    readonly id: string;
    readonly permission_overwrites?: readonly Overwrite[];
}

interface BotMember {
    readonly id: string;
    readonly roles: readonly string[];
}

const ALL = ~0n;

const CHANNEL_PERMISSIONS = [
    'ViewChannel',
    'SendMessages',
    'EmbedLinks',
    'AttachFiles',
    'ReadMessageHistory',
] as const satisfies readonly (keyof typeof PermissionFlagsBits)[];

const union = (bits: readonly string[]): bigint => bits.reduce((all, bit) => all | BigInt(bit), 0n);

export const guildPermissions = (bot: BotMember, roles: readonly Role[], guildId: string): bigint => {
    const held = union(
        roles.filter(({ id }) => id === guildId || bot.roles.includes(id)).map(({ permissions }) => permissions),
    );
    return held & PermissionFlagsBits.Administrator ? ALL : held;
};

export const channelPermissions = (base: bigint, channel: Channel, bot: BotMember, guildId: string): bigint => {
    if (base === ALL) return ALL;
    const overwrites = channel.permission_overwrites ?? [];
    const layers = [
        overwrites.filter(({ id }) => id === guildId),
        overwrites.filter(({ id }) => bot.roles.includes(id)),
        overwrites.filter(({ id }) => id === bot.id),
    ];
    return layers.reduce(
        (held, layer) => (held & ~union(layer.map(({ deny }) => deny))) | union(layer.map(({ allow }) => allow)),
        base,
    );
};

interface Guild {
    readonly bot: BotMember;
    readonly roles: readonly Role[];
    readonly channels: readonly Channel[];
}

const readGuild = async (get: DiscordGet, guildId: string): Promise<Guild> => {
    const { id } = (await get(Routes.user())) as { readonly id: string };
    const { roles: held } = (await get(Routes.guildMember(guildId, id))) as { readonly roles: readonly string[] };
    return {
        bot: { id, roles: held },
        roles: (await get(Routes.guildRoles(guildId))) as readonly Role[],
        channels: (await get(Routes.guildChannels(guildId))) as readonly Channel[],
    };
};

const missingPermissions = (held: bigint): string[] =>
    CHANNEL_PERMISSIONS.filter((name) => !(held & PermissionFlagsBits[name]));

const channelCheck = ({ channels, bot, roles }: Guild, { channels: wanted }: GuildSettings, guildId: string) => {
    const base = guildPermissions(bot, roles, guildId);
    const problems = Object.entries(wanted).flatMap(([name, id]) => {
        const channel = channels.find((candidate) => candidate.id === id);
        if (!channel) return [`the ${name} channel is not in this server`];
        const missing = missingPermissions(channelPermissions(base, channel, bot, guildId));
        return missing.length === 0 ? [] : [`the bot lacks ${missing.join(', ')} in the ${name} channel`];
    });
    if (problems.length > 0) throw new Error(problems.join('; '));
};

const rolesCheck = ({ roles }: Guild, settings: GuildSettings) => {
    const present = new Set(roles.map(({ id }) => id));
    const wanted = [
        { name: 'owner', id: settings.ownerRoleId },
        ...settings.managerRoleIds.map((id) => ({ name: 'manager', id })),
        ...settings.roles,
    ];
    const missing = wanted.filter(({ id }) => !present.has(id)).map(({ name }) => name);
    expect(missing, [], 'the list of roles missing from this server');
};

const demotionCheck = ({ bot, roles }: Guild, settings: GuildSettings, guildId: string) => {
    if (!(guildPermissions(bot, roles, guildId) & PermissionFlagsBits.ManageRoles)) {
        throw new Error('the bot lacks Manage Roles');
    }
    const highest = Math.max(0, ...roles.filter(({ id }) => bot.roles.includes(id)).map(({ position }) => position));
    const crew = new Set(crewRoleIdsOf(settings));
    const above = roles.filter(({ id, position }) => crew.has(id) && position >= highest).map(({ name }) => name);
    expect(above, [], "the list of work roles above the bot's role");
};

export const discordChecks = (get: DiscordGet, guildId: string, settings: GuildSettings): Check[] => {
    let reading: Promise<Guild> | undefined;
    const guild = () => (reading ??= readGuild(get, guildId));
    return [
        {
            name: 'Discord: every command is registered',
            run: async () => {
                const { id } = await guild().then(({ bot }) => bot);
                const registered = (await get(Routes.applicationGuildCommands(id, guildId))) as CommandShape[];
                if (!sameCommands(registered, commandDefinitions() as CommandShape[])) {
                    throw new Error(`the ${String(registered.length)} registered commands differ from this version's`);
                }
            },
        },
        {
            name: 'Discord: the bot can post in its channels',
            run: async () => {
                channelCheck(await guild(), settings, guildId);
            },
        },
        {
            name: 'Discord: the configured roles exist',
            run: async () => {
                rolesCheck(await guild(), settings);
            },
        },
        {
            name: 'Discord: the bot can remove work roles',
            run: async () => {
                demotionCheck(await guild(), settings, guildId);
            },
        },
    ];
};
