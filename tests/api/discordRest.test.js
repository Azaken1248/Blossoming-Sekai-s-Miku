import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { avatarUrl, createDiscordRest, readDiscordAuth } from '../../API/discord/rest.ts';
import { createImageLoader } from '../../API/cards/images.ts';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

const scripted = (answers) => {
    const calls = [];
    const fetch = async (url) => {
        calls.push(url.replace('https://discord.com/api/v10', ''));
        return answers.shift() ?? json([]);
    };
    return { calls, rest: createDiscordRest({ fetch, now: () => 0 }) };
};

describe('readDiscordAuth', () => {
    test('reads BOT_TOKEN and GUILD_ID only', () => {
        assert.deepEqual(readDiscordAuth({ BOT_TOKEN: 'a', GUILD_ID: '100000000000000001' }), {
            botToken: 'a',
            guildId: '100000000000000001',
        });
        assert.deepEqual(readDiscordAuth({ DISCORD_TOKEN: 'b', DISCORD_GUILD_ID: '100000000000000002' }), {
            botToken: undefined,
            guildId: undefined,
        });
        assert.equal(typeof readDiscordAuth(), 'object');
    });
});

describe('avatarUrl', () => {
    test('needs an id and a hash', () => {
        assert.equal(avatarUrl(undefined, 'abc'), null);
        assert.equal(avatarUrl('1', null), null);
    });
    test('animated hashes are gifs', () => {
        assert.equal(avatarUrl('1', 'a_x'), 'https://cdn.discordapp.com/avatars/1/a_x.gif?size=512');
        assert.equal(avatarUrl('1', 'x'), 'https://cdn.discordapp.com/avatars/1/x.png?size=512');
    });
});

describe('lookups by id', () => {
    test('only ask Discord about real snowflakes', async () => {
        const { calls, rest } = scripted([json({ id: '1' }), json({ roles: [] })]);
        assert.equal(await rest.user('../guilds/1/members', 't'), null);
        assert.equal(await rest.member('100000000000000001', 'abc', 't'), null);
        assert.equal(await rest.member('x', '100000000000000002', 't'), null);
        assert.deepEqual(await rest.user('100000000000000003', 't'), { id: '1' });
        assert.deepEqual(await rest.member('100000000000000001', '100000000000000002', 't'), { roles: [] });
        assert.deepEqual(calls, ['/users/100000000000000003', '/guilds/100000000000000001/members/100000000000000002']);
    });
});

describe('member status', () => {
    test('tells a member, someone not in the server, and an answer it cannot read apart', async () => {
        const G = '100000000000000001';
        const M = '100000000000000002';
        const { calls, rest } = scripted([json({ roles: ['9'] }), json({ code: 10007 }, 404), json({}, 500)]);
        assert.deepEqual(await rest.memberStatus(G, M, 't'), { state: 'found', member: { roles: ['9'] } });
        assert.deepEqual(await rest.memberStatus(G, M, 't'), { state: 'absent' });
        assert.deepEqual(await rest.memberStatus(G, M, 't'), { state: 'unknown' });
        assert.deepEqual(await rest.memberStatus(G, 'abc', 't'), { state: 'absent' });
        assert.deepEqual(await rest.memberStatus('x', M, 't'), { state: 'absent' });
        assert.equal(calls.length, 3);
    });
});

describe('member paging', () => {
    const page = (count, last = (index) => ({ user: { id: String(index).padStart(4, '0') } })) =>
        Array.from({ length: count }, (_, index) => last(index));

    test('stops when the last member of a full page has no id', async () => {
        const full = page(1000, (index) => (index === 999 ? { roles: [] } : { user: { id: String(index) } }));
        const { calls, rest } = scripted([json(full)]);
        const members = await rest.members('9', 't');
        assert.equal(members.size, 999);
        assert.deepEqual(calls, ['/guilds/9/members?limit=1000']);
    });
    test('treats an answer that is not a list as the end', async () => {
        const { rest } = scripted([json({ message: 'odd' })]);
        assert.equal((await rest.members('9', 't')).size, 0);
    });
    test('a failed role lookup with nothing cached is an empty map', async () => {
        const { rest } = scripted([json({}, 500)]);
        assert.equal((await rest.roleNames('9', 't')).size, 0);
    });
});

describe('image loading', () => {
    test('fetches only https images from the card hosts', async () => {
        const asked = [];
        const load = createImageLoader(async (url) => {
            asked.push(url);
            return new Response(Buffer.from('hi'));
        });
        for (const url of [
            'http://cdn.discordapp.com/a.png',
            'https://169.254.169.254/latest',
            'https://cdn.discordapp.com.evil.test/a.png',
            'https://sekai.azaken.com/assets/a.png',
        ]) {
            assert.equal(await load(url), '');
        }
        assert.equal(await load('https://api.dicebear.com/9.x/x.png'), 'data:image/png;base64,aGk=');
        assert.equal(await load('not a url'), '');
        assert.deepEqual(asked, ['https://api.dicebear.com/9.x/x.png']);
    });

    test('turns a response into a data URI, defaulting to PNG', async () => {
        const load = createImageLoader(async () => new Response(Buffer.from('hi')));
        assert.equal(await load('https://cdn.discordapp.com/a.png'), 'data:image/png;base64,aGk=');
    });
    test('keeps the content type it was given', async () => {
        const load = createImageLoader(
            async () => new Response(Buffer.from('hi'), { headers: { 'content-type': 'image/gif' } }),
        );
        assert.equal(await load('https://cdn.discordapp.com/a.png'), 'data:image/gif;base64,aGk=');
    });
    test('refuses an error status or a page that is not an image', async () => {
        for (const response of [
            new Response(Buffer.from('hi'), { status: 404, headers: { 'content-type': 'image/png' } }),
            new Response('<html>', { headers: { 'content-type': 'text/html; charset=utf-8' } }),
        ]) {
            assert.equal(await createImageLoader(async () => response)('https://cdn.discordapp.com/a.png'), '');
        }
    });
    test('answers a failure with an empty string', async () => {
        const load = createImageLoader(async () => {
            throw new Error('down');
        });
        assert.equal(await load('https://cdn.discordapp.com/a.png'), '');
    });
});
