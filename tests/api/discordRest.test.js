import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import v8 from 'node:v8';
import vm from 'node:vm';
import { avatarUrl, createDiscordRest, readDiscordAuth } from '../../API/discord/rest.ts';
import sharp from 'sharp';
import { AVATAR_PIXELS, createImageLoader, shrinkAvatar } from '../../Cards/images.ts';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

const scripted = (answers, options = {}) => {
    const calls = [];
    const clock = { at: 0 };
    const fetch = async (url) => {
        calls.push(url.replace('https://discord.com/api/v10', ''));
        return answers.shift() ?? json([]);
    };
    return { calls, clock, rest: createDiscordRest({ fetch, now: () => clock.at, ...options }) };
};

const G = '100000000000000001';
const M = '100000000000000002';
const MINUTE = 60 * 1000;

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
        assert.deepEqual(await rest.cachedMember(G, 'abc', 't'), { state: 'absent' });
        assert.deepEqual(await rest.cachedMember('x', M, 't'), { state: 'absent' });
        assert.deepEqual(await rest.user('100000000000000003', 't'), { id: '1' });
        assert.deepEqual(await rest.cachedMember(G, M, 't'), { state: 'found', member: { roles: [] } });
        assert.deepEqual(calls, ['/users/100000000000000003', `/guilds/${G}/members/${M}`]);
    });
});

describe('member status', () => {
    test('tells a member, someone not in the server, and an answer it cannot read apart', async () => {
        const { calls, rest } = scripted([json({ roles: ['9'] }), json({ code: 10007 }, 404), json({}, 500)]);
        assert.deepEqual(await rest.memberStatus(G, M, 't'), { state: 'found', member: { roles: ['9'] } });
        assert.deepEqual(await rest.memberStatus(G, M, 't'), { state: 'absent' });
        assert.deepEqual(await rest.memberStatus(G, M, 't'), { state: 'unknown' });
        assert.deepEqual(await rest.memberStatus(G, 'abc', 't'), { state: 'absent' });
        assert.deepEqual(await rest.memberStatus('x', M, 't'), { state: 'absent' });
        assert.equal(calls.length, 3);
    });
});

describe('a Discord that does not answer in time', () => {
    const hanging = () => {
        const seen = [];
        const fetch = (url, init) => {
            seen.push(init.signal instanceof AbortSignal);
            return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
        };
        return { seen, rest: createDiscordRest({ fetch, now: () => 0, timeoutMs: 20 }) };
    };

    test('is an unknown member, no user and no roles, never a hung request', async () => {
        const { seen, rest } = hanging();
        assert.deepEqual(await rest.memberStatus(G, M, 't'), { state: 'unknown' });
        assert.deepEqual(await rest.cachedMember(G, M, 't'), { state: 'unknown' });
        assert.equal(await rest.user(M, 't'), null);
        assert.deepEqual(await rest.roleNames(G, 't'), new Map());
        assert.deepEqual(seen, [true, true, true, true]);
    });

    test('any other network failure still fails the call', async () => {
        const rest = createDiscordRest({
            fetch: () => Promise.reject(new TypeError('fetch failed')),
            now: () => 0,
        });
        await assert.rejects(rest.memberStatus(G, M, 't'), /fetch failed/);
    });
});

describe('cached member lookups', () => {
    test('keeps a member and an absence for two minutes, and asks again after', async () => {
        const { calls, clock, rest } = scripted([json({ roles: ['9'] }), json({}, 404), json({ roles: [] })]);
        const other = '100000000000000003';
        assert.deepEqual(await rest.cachedMember(G, M, 't'), { state: 'found', member: { roles: ['9'] } });
        assert.deepEqual(await rest.cachedMember(G, other, 't'), { state: 'absent' });
        clock.at = 2 * MINUTE - 1;
        assert.deepEqual(await rest.cachedMember(G, M, 't'), { state: 'found', member: { roles: ['9'] } });
        assert.deepEqual(await rest.cachedMember(G, other, 't'), { state: 'absent' });
        clock.at = 2 * MINUTE;
        assert.deepEqual(await rest.cachedMember(G, M, 't'), { state: 'found', member: { roles: [] } });
        assert.deepEqual(calls, [
            `/guilds/${G}/members/${M}`,
            `/guilds/${G}/members/${other}`,
            `/guilds/${G}/members/${M}`,
        ]);
    });

    test('does not keep an answer it cannot read', async () => {
        const { calls, rest } = scripted([json({}, 500), json({ roles: [] })]);
        assert.deepEqual(await rest.cachedMember(G, M, 't'), { state: 'unknown' });
        assert.deepEqual(await rest.cachedMember(G, M, 't'), { state: 'found', member: { roles: [] } });
        assert.equal(calls.length, 2);
    });

    test('keeps members of each guild apart', async () => {
        const { calls, rest } = scripted([json({ roles: ['1'] }), json({ roles: ['2'] })]);
        const other = '100000000000000009';
        assert.deepEqual(await rest.cachedMember(G, M, 't'), { state: 'found', member: { roles: ['1'] } });
        assert.deepEqual(await rest.cachedMember(other, M, 't'), { state: 'found', member: { roles: ['2'] } });
        assert.equal(calls.length, 2);
    });

    test('asks once for a member wanted by many requests at the same time', async () => {
        const { calls, rest } = scripted([json({ roles: [] })]);
        const answers = await Promise.all(Array.from({ length: 20 }, () => rest.cachedMember(G, M, 't')));
        assert.equal(new Set(answers.map((answer) => JSON.stringify(answer))).size, 1);
        assert.equal(calls.length, 1);
    });

    test('lets go of a lookup that failed so the next request asks again', async () => {
        let fail = true;
        const rest = createDiscordRest({
            fetch: async () => {
                if (fail) throw new Error('down');
                return json({ roles: [] });
            },
            now: () => 0,
        });
        await assert.rejects(rest.cachedMember(G, M, 't'), /down/);
        fail = false;
        assert.deepEqual(await rest.cachedMember(G, M, 't'), { state: 'found', member: { roles: [] } });
    });

    test('forgets the least recently used member past its cap', async () => {
        const { calls, rest } = scripted([], { membersKept: 2 });
        const ids = ['100000000000000011', '100000000000000012', '100000000000000013'];
        for (const id of ids) await rest.cachedMember(G, id, 't');
        await rest.cachedMember(G, ids[2], 't');
        await rest.cachedMember(G, ids[0], 't');
        assert.equal(calls.length, 4);
    });

    test('a million different lookups stay within the cap and the API memory limit', async () => {
        const body = JSON.stringify({
            roles: ['700000000000000001', '700000000000000002'],
            user: { id: M, username: 'someone', global_name: 'Some One', avatar: 'abcdef0123456789abcdef0123456789' },
        });
        let calls = 0;
        const rest = createDiscordRest({
            fetch: async () => {
                calls += 1;
                return new Response(body);
            },
            now: () => 0,
        });
        const LOOKUPS = 1_000_000;
        const idOf = (index) => String(100000000000000000n + BigInt(index));
        const before = process.memoryUsage().heapUsed;
        for (let index = 0; index < LOOKUPS; index += 1) await rest.cachedMember(G, idOf(index), 't');
        v8.setFlagsFromString('--expose-gc');
        vm.runInNewContext('gc')();
        const after = process.memoryUsage().heapUsed;
        assert.equal(calls, LOOKUPS);
        assert.ok(after - before < 64 * 1024 * 1024, `grew ${String(Math.round((after - before) / 1048576))} MB`);
        assert.ok(after < 512 * 1024 * 1024);
        await rest.cachedMember(G, idOf(LOOKUPS - 1), 't');
        await rest.cachedMember(G, idOf(0), 't');
        assert.equal(calls, LOOKUPS + 1);
    });

    test('a failed role lookup with nothing cached is an empty map', async () => {
        const { rest } = scripted([json({}, 500)]);
        assert.equal((await rest.roleNames('9', 't')).size, 0);
    });
});

describe('image loading', () => {
    const same = async (image) => image;

    test('fetches only https images from the Discord CDN', async () => {
        const asked = [];
        const load = createImageLoader(async (url) => {
            asked.push(url);
            return new Response(Buffer.from('hi'));
        }, same);
        for (const url of [
            'http://cdn.discordapp.com/a.png',
            'https://169.254.169.254/latest',
            'https://cdn.discordapp.com.evil.test/a.png',
            'https://sekai.azaken.com/assets/a.png',
            'https://api.dicebear.com/9.x/x.png',
        ]) {
            assert.equal(await load(url), '');
        }
        assert.equal(await load('https://cdn.discordapp.com/a.png'), 'data:image/png;base64,aGk=');
        assert.equal(await load('not a url'), '');
        assert.deepEqual(asked, ['https://cdn.discordapp.com/a.png']);
    });

    test('shrinks what it fetches into a PNG data URI, whatever type it came as', async () => {
        const shrunk = [];
        const load = createImageLoader(
            async () => new Response(Buffer.from('hi'), { headers: { 'content-type': 'image/gif' } }),
            async (image) => {
                shrunk.push(image.toString());
                return Buffer.from('ok');
            },
        );
        assert.equal(await load('https://cdn.discordapp.com/a.gif'), 'data:image/png;base64,b2s=');
        assert.deepEqual(shrunk, ['hi']);
    });

    test('refuses an error status or a page that is not an image', async () => {
        for (const response of [
            new Response(Buffer.from('hi'), { status: 404, headers: { 'content-type': 'image/png' } }),
            new Response('<html>', { headers: { 'content-type': 'text/html; charset=utf-8' } }),
        ]) {
            assert.equal(await createImageLoader(async () => response, same)('https://cdn.discordapp.com/a.png'), '');
        }
    });

    test('answers a failure, or an image it cannot read, with an empty string', async () => {
        const down = createImageLoader(async () => {
            throw new Error('down');
        }, same);
        assert.equal(await down('https://cdn.discordapp.com/a.png'), '');
        const broken = createImageLoader(async () => new Response(Buffer.from('not an image')));
        assert.equal(await broken('https://cdn.discordapp.com/a.png'), '');
    });

    test('gives up on a host that does not answer in time', async () => {
        const load = createImageLoader(
            (_url, { signal }) =>
                new Promise((_, reject) => {
                    signal.addEventListener('abort', () => reject(signal.reason));
                }),
            same,
            20,
        );
        const started = performance.now();
        assert.equal(await load('https://cdn.discordapp.com/a.png'), '');
        assert.ok(performance.now() - started < 1000);
    });

    test('shrinks a real avatar to the size the card draws it at', async () => {
        const avatar = await sharp({
            create: { width: 600, height: 400, channels: 3, background: '#94e2d5' },
        })
            .png()
            .toBuffer();
        const metadata = await sharp(await shrinkAvatar(avatar)).metadata();
        assert.deepEqual([metadata.format, metadata.width, metadata.height], ['png', AVATAR_PIXELS, AVATAR_PIXELS]);
    });
});
