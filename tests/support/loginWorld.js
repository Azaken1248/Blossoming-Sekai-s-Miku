import { after, before, beforeEach, mock } from 'node:test';
import request from 'supertest';
import { startDatabase } from './database.js';
import { captureLogs } from './logs.js';

export const SITE = 'https://site.test';
export const GUILD = '300000000000000001';
export const MANAGER_ROLE = '1451202870455173151';
export const MEMBER = '100000000000000001';
export const SHARER = '100000000000000002';
export const STAFF = '100000000000000003';
export const OUTSIDER = '100000000000000004';
export const STRANGER = '100000000000000005';

export const LOGIN_ENV = {
    DISCORD_CLIENT_ID: '200000000000000001',
    DISCORD_CLIENT_SECRET: 'client-secret',
    SESSION_SECRET: 's'.repeat(40),
    API_PUBLIC_URL: 'https://api.test/',
    FRONTEND_URL: SITE,
    CORS_ORIGINS: SITE,
    BOT_TOKEN: 'bot-token',
    GUILD_ID: GUILD,
};

export let database;
export let app;
export let User;
export let Assignment;
export let logs;

export const discord = { guild: new Map(), down: false, tokenFails: false, userThrows: false };

export const json = (status, body) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export const fakeDiscord = async (url, init = {}) => {
    const { pathname } = new URL(url);
    if (pathname === '/api/v10/oauth2/token') {
        const code = new URLSearchParams(init.body).get('code');
        return discord.tokenFails ? json(400, { error: 'invalid_grant' }) : json(200, { access_token: `at-${code}` });
    }
    if (pathname === '/api/v10/users/@me') {
        if (discord.userThrows) throw new Error('discord down');
        const id = init.headers.Authorization.replace('Bearer at-', '');
        return json(200, {
            id,
            username: `user${id.slice(-1)}`,
            global_name: id === MEMBER ? 'Member One' : null,
            avatar: id === MEMBER ? 'a_hash' : null,
        });
    }
    if (pathname === `/api/v10/guilds/${GUILD}/members`) {
        return json(
            200,
            [...discord.guild].map(([id, roles]) => ({ user: { id, username: `user${id.slice(-1)}` }, roles })),
        );
    }
    const member = /^\/api\/v10\/guilds\/(\d+)\/members\/(\d+)$/.exec(pathname);
    if (member) {
        if (discord.down) return json(500, {});
        const roles = discord.guild.get(member[2]);
        return roles ? json(200, { user: { id: member[2] }, roles }) : json(404, { code: 10007 });
    }
    return json(404, {});
};

export const useLoginWorld = (name) => {
    before(async () => {
        Object.assign(process.env, LOGIN_ENV);
        mock.method(globalThis, 'fetch', fakeDiscord);
        const sharp = (input) => ({
            png: () => ({ toBuffer: async () => Buffer.from('png-bytes') }),
            resize: () => ({ png: () => ({ toBuffer: async () => Buffer.from(input) }) }),
        });
        sharp.concurrency = () => 1;
        sharp.cache = () => undefined;
        mock.module('sharp', { exports: { default: sharp } });
        database = await startDatabase(name);
        ({ default: app } = await import('../../API/app.ts'));
        ({ default: User } = await import('../../DB/Schemas/user.ts'));
        ({ default: Assignment } = await import('../../DB/Schemas/assignment.ts'));
    });

    beforeEach(async (t) => {
        logs = captureLogs(t);
        process.env.READ_ACCESS = 'gated';
        Object.assign(discord, { down: false, tokenFails: false, userThrows: false });
        discord.guild = new Map([
            [MEMBER, []],
            [SHARER, []],
            [STAFF, [MANAGER_ROLE]],
            [OUTSIDER, []],
        ]);
        await database.reset();
        await database.db().collection('sessions').deleteMany({});
        await User.create({ discordId: MEMBER, username: 'member.one', joinedAt: new Date('2026-01-01') });
        await User.create({
            discordId: SHARER,
            username: 'sharer.two',
            joinedAt: new Date('2026-01-02'),
            profileVisibility: 'public',
        });
    });

    after(async () => {
        for (const name of [...Object.keys(LOGIN_ENV), 'READ_ACCESS']) Reflect.deleteProperty(process.env, name);
        await database.stop();
    });
};

export const sessions = () => database.db().collection('sessions');

export const startLogin = async (agent, returnTo = '/profile/me') => {
    const response = await agent.get(`/auth/discord/login?return=${encodeURIComponent(returnTo)}`).expect(302);
    return { response, state: new URL(response.headers.location).searchParams.get('state') };
};

export const logIn = async (discordId, returnTo) => {
    const agent = request.agent(app);
    const { state } = await startLogin(agent, returnTo);
    const callback = await agent.get(`/auth/discord/callback?code=${discordId}&state=${state}`).expect(302);
    return { agent, callback };
};

export const csrfOf = async (agent) => (await agent.get('/auth/me').expect(200)).body.data.csrfToken;
