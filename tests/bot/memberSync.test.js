import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startDatabase } from '../support/database.js';
import { captureLogs } from '../support/logs.js';

const GUILD = '900000000000000001';
let database;
let User;
let sync;

const eventMember = (id, { guildId = GUILD, nickname, globalName, avatar, roles = [] } = {}) => ({
    id,
    guild: { id: guildId },
    nickname,
    user: { username: `u${id}`, globalName, avatar },
    roles: { cache: new Map([[guildId, {}], ...roles.map((role) => [role, {}])]) },
});

const discordOf = async (discordId) => (await User.findOne({ discordId }).lean()).discord;

const fakeClient = () => {
    const handlers = new Map();
    return { handlers, on: (event, handler) => handlers.set(event, handler) };
};

before(async () => {
    database = await startDatabase('sekai_member_sync');
    User = (await import('../../DB/Schemas/user.ts')).default;
    sync = await import('../../Discord/memberSync.ts');
});
beforeEach(async () => {
    await database.reset();
    await User.create({ discordId: '11', username: 'stored.eleven' });
    await User.create({ discordId: '12', username: 'stored.twelve' });
});
after(() => database.stop());

describe('member events', () => {
    test('reads a discord.js member as Discord sends it, without the everyone role', () => {
        assert.deepEqual(
            sync.rawMemberOf(eventMember('11', { nickname: 'Elf', globalName: 'Eleven', avatar: 'a', roles: ['r1'] })),
            {
                user: { id: '11', username: 'u11', global_name: 'Eleven', avatar: 'a' },
                nick: 'Elf',
                roles: ['r1'],
            },
        );
        assert.deepEqual(sync.rawMemberOf(eventMember('11')), {
            user: { id: '11', username: 'u11', global_name: null, avatar: null },
            nick: null,
            roles: [],
        });
    });

    test('keeps the stored member up to date as people join, change and leave', async () => {
        const client = fakeClient();
        sync.watchMembers(client, GUILD);
        await client.handlers.get('guildMemberAdd')(eventMember('11', { nickname: 'Elf', globalName: 'Eleven' }));
        assert.equal((await discordOf('11')).displayName, 'Eleven');
        assert.deepEqual((await discordOf('11')).names, ['Elf', 'Eleven', 'u11']);
        await client.handlers.get('guildMemberUpdate')(eventMember('11'), eventMember('11', { roles: ['r2'] }));
        assert.deepEqual((await discordOf('11')).roleIds, ['r2']);
        await client.handlers.get('guildMemberRemove')(eventMember('11'));
        assert.equal((await discordOf('11')).inGuild, false);
    });

    test('ignores other guilds', async () => {
        const client = fakeClient();
        sync.watchMembers(client, GUILD);
        const elsewhere = eventMember('12', { guildId: '900000000000000002' });
        assert.equal(await client.handlers.get('guildMemberAdd')(elsewhere), undefined);
        assert.equal(await client.handlers.get('guildMemberRemove')(elsewhere), undefined);
        assert.equal(await discordOf('12'), undefined);
    });

    test('logs a write that fails without throwing', async (t) => {
        const logs = captureLogs(t);
        const client = fakeClient();
        sync.watchMembers(client, GUILD);
        await database.stop();
        try {
            await client.handlers.get('guildMemberAdd')(eventMember('11'));
            await client.handlers.get('guildMemberRemove')(eventMember('12'));
        } finally {
            database = await startDatabase('sekai_member_sync');
        }
        assert.deepEqual(
            logs.lines.filter(({ event }) => event === 'members.record_failed').map(({ discordId }) => discordId),
            ['11', '12'],
        );
    });
});

describe('member sync', () => {
    test('pages the guild through Discord and logs what it stored', async (t) => {
        const logs = captureLogs(t);
        const asked = [];
        const rest = {
            get: async (route, { query }) => {
                asked.push(`${route}?${query.toString()}`);
                return [{ user: { id: '11', username: 'u11', global_name: 'Eleven' }, roles: ['r1'] }];
            },
        };
        await sync.syncMembers(GUILD, rest);
        assert.deepEqual(asked, [`/guilds/${GUILD}/members?limit=1000`]);
        assert.equal((await discordOf('11')).displayName, 'Eleven');
        assert.equal((await discordOf('12')).inGuild, false);
        const synced = logs.lines.find(({ event }) => event === 'members.synced');
        assert.deepEqual([synced.members, synced.stored, synced.left], [1, 1, 1]);
    });

    test('asks for the next page after the last member', async () => {
        const asked = [];
        const full = Array.from({ length: 1000 }, (_, index) => ({ user: { id: String(1000 + index) } }));
        const rest = {
            get: async (_route, { query }) => {
                asked.push(query.get('after'));
                return asked.length === 1 ? full : [];
            },
        };
        await sync.syncMembers(GUILD, rest);
        assert.deepEqual(asked, [null, '1999']);
    });

    test('logs a sync that fails and marks nobody as left', async (t) => {
        const logs = captureLogs(t);
        await sync.syncMembers(GUILD, {
            get: async () => {
                throw new Error('429');
            },
        });
        assert.equal(await discordOf('12'), undefined);
        assert.deepEqual(logs.events(), ['members.sync_failed']);
    });
});
