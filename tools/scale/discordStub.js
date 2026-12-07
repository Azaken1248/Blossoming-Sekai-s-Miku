import { setTimeout as sleep } from 'node:timers/promises';
import sharp from 'sharp';

export const STUB_GUILD_ID = '100000000000000001';
export const STUB_ROLE_ID = '100000000000000002';
export const STUB_AVATAR = 'scalestubavatar';
export const STUB_DELAY_MS = 50;
const DISCORD_API = 'https://discord.com/api/v10/';
const DISCORD_CDN = 'https://cdn.discordapp.com/avatars/';

export const stubAvatar = () =>
    sharp({
        create: {
            width: 512,
            height: 512,
            channels: 3,
            background: '#39c5bb',
            noise: { type: 'gaussian', mean: 128, sigma: 40 },
        },
    })
        .png()
        .toBuffer();

const json = (value) => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });

const userOf = (id) => ({ id, username: `member${id.slice(-6)}`, global_name: null, avatar: STUB_AVATAR });

const discordAnswer = (path) => {
    const [, guildId, kind, id] = /^guilds\/(\d+)\/(roles|members)\/?(\d*)$/.exec(path) ?? [];
    if (kind === 'roles')
        return json([
            { id: guildId, name: '@everyone' },
            { id: STUB_ROLE_ID, name: 'VA' },
        ]);
    if (kind === 'members' && id) return json({ user: userOf(id), roles: [STUB_ROLE_ID] });
    const user = /^users\/(\d+)$/.exec(path);
    if (user) return json(userOf(user[1]));
    return new Response(null, { status: 404 });
};

export const createStubFetch = (avatar, delayMs = STUB_DELAY_MS) => {
    const outside = (url) => Promise.reject(new Error(`the scale stub refuses calls outside Discord: ${url}`));
    return async (input) => {
        const url = String(input);
        if (!url.startsWith(DISCORD_API) && !url.startsWith(DISCORD_CDN)) return outside(url);
        await sleep(delayMs);
        if (url.startsWith(DISCORD_CDN)) return new Response(avatar, { headers: { 'content-type': 'image/png' } });
        return discordAnswer(url.slice(DISCORD_API.length));
    };
};

export const installStubs = (scope, proc, primary, stubFetch) => {
    scope.fetch = stubFetch;
    if (primary) proc.once('disconnect', () => proc.kill(proc.pid, 'SIGTERM'));
};
