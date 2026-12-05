import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createGuildLookup } from '../../API/discord/guild.ts';

const ROLES = new Map([
    ['r0', '@everyone'],
    ['r1', 'Voice Actor'],
]);

const fakeRest = ({ user = null, status = { state: 'absent' }, fail = false } = {}) => {
    const calls = [];
    const rest = {
        roleNames: async (...args) => {
            calls.push(['roleNames', ...args]);
            return ROLES;
        },
        user: async (...args) => {
            calls.push(['user', ...args]);
            if (fail) throw new Error('down');
            return user;
        },
        cachedMember: async (...args) => {
            calls.push(['cachedMember', ...args]);
            return status;
        },
    };
    return { calls, rest };
};

const auth = (botToken, guildId) => () => ({ botToken, guildId });
const found = (member) => ({ state: 'found', member });

describe('avatar', () => {
    test('needs a token', async () => {
        const { calls, rest } = fakeRest();
        assert.deepEqual(await createGuildLookup(rest, auth(undefined, 'g')).avatar('1'), { avatarUrl: null });
        assert.deepEqual(calls, []);
    });
    test('without a guild asks only for the user', async () => {
        const { calls, rest } = fakeRest({ user: { id: '1', avatar: 'h' } });
        assert.deepEqual(await createGuildLookup(rest, auth('t', undefined)).avatar('1'), {
            avatarUrl: 'https://cdn.discordapp.com/avatars/1/h.png?size=512',
        });
        assert.deepEqual(calls, [['user', '1', 't']]);
    });
    test('takes the avatar from the member when they are in the guild', async () => {
        const { calls, rest } = fakeRest({ status: found({ user: { id: '1', avatar: 'a_m' }, roles: ['r1'] }) });
        assert.deepEqual(await createGuildLookup(rest, auth('t', 'g')).avatar('1'), {
            avatarUrl: 'https://cdn.discordapp.com/avatars/1/a_m.gif?size=512',
        });
        assert.deepEqual(calls, [['cachedMember', 'g', '1', 't']]);
    });
    test('asks for the user when the member left', async () => {
        const { calls, rest } = fakeRest({ user: { id: '1', avatar: 'h' } });
        assert.deepEqual(await createGuildLookup(rest, auth('t', 'g')).avatar('1'), {
            avatarUrl: 'https://cdn.discordapp.com/avatars/1/h.png?size=512',
        });
        assert.deepEqual(calls, [
            ['cachedMember', 'g', '1', 't'],
            ['user', '1', 't'],
        ]);
    });
    test('a failure leaves the avatar empty', async () => {
        const { rest } = fakeRest({ fail: true });
        assert.deepEqual(await createGuildLookup(rest, auth('t', 'g')).avatar('1'), { avatarUrl: null });
    });
});

describe('members', () => {
    test('nobody and no roles without a token and a guild', async () => {
        const { calls, rest } = fakeRest({ status: found({ user: { id: '1' } }) });
        assert.equal(await createGuildLookup(rest, auth('t', undefined)).find('1'), null);
        assert.equal(await createGuildLookup(rest, auth(undefined, 'g')).find('1'), null);
        assert.equal(await createGuildLookup(rest, auth('t', undefined)).roles(), null);
        assert.equal(await createGuildLookup(rest, auth(undefined, 'g')).roles(), null);
        assert.deepEqual(calls, []);
    });
    test('the guild role map', async () => {
        const { calls, rest } = fakeRest();
        assert.equal(await createGuildLookup(rest, auth('t', 'g')).roles(), ROLES);
        assert.deepEqual(calls, [['roleNames', 'g', 't']]);
    });
    test('one member by name, avatar and role names', async () => {
        const { calls, rest } = fakeRest({
            status: found({
                user: { id: '1', username: 'u1', global_name: 'Global', avatar: 'a' },
                roles: ['r0', 'r1', 'r9'],
            }),
        });
        assert.deepEqual(await createGuildLookup(rest, auth('t', 'g')).find('1'), {
            displayName: 'Global',
            avatarUrl: 'https://cdn.discordapp.com/avatars/1/a.png?size=512',
            roleNames: ['Voice Actor'],
        });
        assert.deepEqual(calls, [
            ['cachedMember', 'g', '1', 't'],
            ['roleNames', 'g', 't'],
        ]);
    });
    test('falls back to the username, and to nothing', async () => {
        const named = fakeRest({ status: found({ user: { id: '2', username: 'u2' } }) });
        assert.deepEqual(await createGuildLookup(named.rest, auth('t', 'g')).find('2'), {
            displayName: 'u2',
            avatarUrl: null,
            roleNames: [],
        });
        const bare = fakeRest({ status: found({ roles: ['r1'] }) });
        assert.deepEqual(await createGuildLookup(bare.rest, auth('t', 'g')).find('3'), {
            displayName: null,
            avatarUrl: null,
            roleNames: ['Voice Actor'],
        });
    });
    test('nobody when they are not in the guild or Discord cannot say', async () => {
        for (const status of [{ state: 'absent' }, { state: 'unknown' }]) {
            const { calls, rest } = fakeRest({ status });
            assert.equal(await createGuildLookup(rest, auth('t', 'g')).find('9'), null);
            assert.deepEqual(calls, [['cachedMember', 'g', '9', 't']]);
        }
    });
});
