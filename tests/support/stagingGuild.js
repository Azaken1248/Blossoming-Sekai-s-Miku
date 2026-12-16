import assert from 'node:assert/strict';
import { PermissionFlagsBits as P } from 'discord.js';
import { envGuildSettings } from '../../Config/guildSettings.ts';
import { commandDefinitions } from '../../Discord/definitions.ts';

export const settings = envGuildSettings().current();
export const GUILD = '900000000000000001';
export const BOT = '900000000000000002';
export const BOT_ROLE = '900000000000000003';
export const POSTING = P.ViewChannel | P.SendMessages | P.EmbedLinks | P.AttachFiles | P.ReadMessageHistory;

export const role = (id, position, permissions = 0n) => ({
    id,
    name: `role ${id}`,
    position,
    permissions: String(permissions),
});

export const world = (changes = {}) => ({
    commands: commandDefinitions(),
    botRoles: [BOT_ROLE],
    roles: [
        role(GUILD, 0, POSTING),
        role(BOT_ROLE, 50, P.ManageRoles),
        ...[settings.ownerRoleId, ...settings.managerRoleIds].map((id) => role(id, 60)),
        ...settings.roles.map(({ id }, index) => role(id, index + 1)),
    ],
    channels: Object.values(settings.channels).map((id) => ({ id })),
    ...changes,
});

export const discordGet = (changes) => {
    const { commands, botRoles, roles, channels } = world(changes);
    const answers = {
        '/users/@me': { id: BOT },
        [`/guilds/${GUILD}/members/${BOT}`]: { roles: botRoles },
        [`/guilds/${GUILD}/roles`]: roles,
        [`/guilds/${GUILD}/channels`]: channels,
        [`/applications/${BOT}/guilds/${GUILD}/commands`]: commands,
    };
    return async (route) => {
        assert.ok(route in answers, route);
        return answers[route];
    };
};
