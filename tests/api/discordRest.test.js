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
    test('prefers BOT_TOKEN and GUILD_ID', () => {
        const env = { BOT_TOKEN: 'a', DISCORD_TOKEN: 'b', GUILD_ID: '1', DISCORD_GUILD_ID: '2', SERVER_GUILD_ID: '3' };
        assert.deepEqual(readDiscordAuth(env), { botToken: 'a', guildId: '1' });
    });
    test('falls back through the older names', () => {
        assert.deepEqual(readDiscordAuth({ DISCORD_TOKEN: 'b', DISCORD_GUILD_ID: '2' }), {
            botToken: 'b',
            guildId: '2',
        });
        assert.deepEqual(readDiscordAuth({ SERVER_GUILD_ID: '3' }), { botToken: undefined, guildId: '3' });
    });
    test('reads the process environment by default', () => {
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
        ]) {
            assert.equal(await load(url), '');
        }
        assert.equal(await load('https://api.dicebear.com/9.x/x.png'), 'data:image/png;base64,aGk=');
        assert.equal(await load('https://sekai.azaken.com/assets/a.png'), 'data:image/png;base64,aGk=');
        assert.equal(await load('not a url'), '');
        assert.deepEqual(asked, ['https://api.dicebear.com/9.x/x.png', 'https://sekai.azaken.com/assets/a.png']);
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
    test('answers a failure with an empty string', async () => {
        const load = createImageLoader(async () => {
            throw new Error('down');
        });
        assert.equal(await load('https://cdn.discordapp.com/a.png'), '');
    });
});
