import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PermissionFlagsBits as P } from 'discord.js';
import { crewRoleIdsOf } from '../../Config/guildSettings.ts';
import { commandDefinitions } from '../../Discord/definitions.ts';
import { runChecks } from '../../Staging/checks.ts';
import { channelPermissions, discordChecks, guildPermissions } from '../../Staging/discordChecks.ts';
import { BOT, BOT_ROLE, discordGet, GUILD, POSTING, role, settings, world } from '../support/stagingGuild.js';

const check = async (changes) => {
    const lines = [];
    const passed = await runChecks(discordChecks(discordGet(changes), GUILD, settings), (line) => lines.push(line));
    return { passed, failed: lines.filter((line) => line.startsWith('FAIL')) };
};

test('a complete test server passes', async () => {
    assert.deepEqual(await check(), { passed: true, failed: [] });
});

test('names commands that differ from this version', async () => {
    const { failed } = await check({ commands: commandDefinitions().slice(1) });
    assert.equal(failed.length, 1);
    assert.match(failed[0], /registered commands differ from this version's/);
});

test('names a missing channel and the permissions missing in another', async () => {
    const { log, reminder } = settings.channels;
    const { failed } = await check({
        channels: [
            { id: log },
            { id: reminder, permission_overwrites: [{ id: BOT, allow: '0', deny: String(P.SendMessages) }] },
        ],
    });
    assert.deepEqual(failed, [
        'FAIL  Discord: the bot can post in its channels: the bot lacks SendMessages in the reminder channel; the approval channel is not in this server',
    ]);
});

test('names roles missing from the server', async () => {
    const { failed } = await check({ roles: world().roles.filter(({ id }) => id !== settings.roles[0].id) });
    assert.deepEqual(failed, [
        `FAIL  Discord: the configured roles exist: the list of roles missing from this server is ["${settings.roles[0].name}"], expected []`,
    ]);
});

test('names work roles the bot cannot remove', async () => {
    const [crew] = crewRoleIdsOf(settings);
    const above = world().roles.map((one) => (one.id === crew ? { ...one, position: 51 } : one));
    assert.match((await check({ roles: above })).failed[0], /work roles above the bot's role is \["role \d+"\]/);
    assert.match((await check({ botRoles: [] })).failed[0], /the bot lacks Manage Roles/);
});

test('works out permissions the way Discord does', () => {
    const bot = { id: BOT, roles: [BOT_ROLE] };
    const base = guildPermissions(bot, world().roles, GUILD);
    assert.equal(base, POSTING | P.ManageRoles);
    const admin = guildPermissions(bot, [role(BOT_ROLE, 1, P.Administrator)], GUILD);
    const hidden = { id: 'c', permission_overwrites: [{ id: GUILD, allow: '0', deny: String(P.ViewChannel) }] };
    assert.equal(channelPermissions(admin, hidden, bot, GUILD) & POSTING, POSTING);
    assert.equal(channelPermissions(base, hidden, bot, GUILD) & P.ViewChannel, 0n);
    const invited = {
        id: 'c',
        permission_overwrites: [
            ...hidden.permission_overwrites,
            { id: BOT_ROLE, allow: String(P.ViewChannel), deny: '0' },
        ],
    };
    assert.equal(channelPermissions(base, invited, bot, GUILD) & P.ViewChannel, P.ViewChannel);
});
