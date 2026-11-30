import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createMembershipCheck } from '../../API/access/membership.ts';
import { authorizeUrl, createDiscordOAuth } from '../../API/auth/discordOAuth.ts';
import { captureLogs } from '../support/logs.js';

const ID = '100000000000000001';
const AUTH = { botToken: 'bot', guildId: '300000000000000001' };

const check = ({
    status = { state: 'found', member: { roles: [] } },
    auth = AUTH,
    staff = false,
    onboarded = false,
} = {}) => {
    const calls = [];
    const membership = createMembershipCheck({
        rest: {
            memberStatus: async (...args) => {
                calls.push(args);
                if (status instanceof Error) throw status;
                return status;
            },
        },
        auth: () => auth,
        isStaff: (actor) => {
            calls.push(['staff', actor]);
            return staff;
        },
        isOnboarded: async () => onboarded,
    });
    return { membership, calls };
};

describe('membership check', () => {
    test('asks the server with the bot token and the member roles', async () => {
        const { membership, calls } = check({ status: { state: 'found', member: { roles: ['9'] } }, onboarded: true });
        assert.equal(await membership(ID), 'member');
        assert.deepEqual(calls, [
            [AUTH.guildId, ID, AUTH.botToken],
            ['staff', { id: ID, roleIds: ['9'] }],
        ]);
    });

    test('staff come first, then onboarded members; others and people not in the server are refused', async () => {
        assert.equal(await check({ staff: true }).membership(ID), 'staff');
        assert.equal(await check({ status: { state: 'found', member: {} }, staff: true }).membership(ID), 'staff');
        assert.equal(await check().membership(ID), 'refused');
        assert.equal(await check({ status: { state: 'absent' }, onboarded: true }).membership(ID), 'refused');
    });

    test('cannot tell when the server or the settings are not there', async (t) => {
        const logs = captureLogs(t);
        assert.equal(await check({ status: { state: 'unknown' } }).membership(ID), 'unknown');
        assert.equal(await check({ status: new Error('socket hang up') }).membership(ID), 'unknown');
        assert.deepEqual(logs.events(), ['auth.membership_unavailable']);
        for (const auth of [
            { botToken: undefined, guildId: AUTH.guildId },
            { botToken: 'bot', guildId: undefined },
        ]) {
            const { membership, calls } = check({ auth });
            assert.equal(await membership(ID), 'unknown');
            assert.deepEqual(calls, []);
        }
    });
});

describe('Discord OAuth', () => {
    const credentials = {
        clientId: '200000000000000001',
        clientSecret: 'shh',
        callbackUrl: 'https://api.test/auth/discord/callback',
    };
    const json = (status, body) => new Response(JSON.stringify(body), { status });

    const oauth = (answers) => {
        const calls = [];
        const client = createDiscordOAuth(async (url, init) => {
            calls.push([url, init]);
            return answers.shift();
        });
        return { client, calls };
    };

    test('exchanges the code with the app credentials, then reads who logged in', async () => {
        const { client, calls } = oauth([
            json(200, { access_token: 'at' }),
            json(200, { id: ID, username: 'va', global_name: 'VA One', avatar: 'hash' }),
        ]);
        assert.deepEqual(await client.identify(credentials, 'the-code'), {
            id: ID,
            username: 'VA One',
            avatarUrl: `https://cdn.discordapp.com/avatars/${ID}/hash.png?size=512`,
        });
        const [[tokenUrl, token], [meUrl, me]] = calls;
        assert.equal(tokenUrl, 'https://discord.com/api/v10/oauth2/token');
        assert.equal(token.method, 'POST');
        assert.equal(token.headers.Authorization, `Basic ${Buffer.from('200000000000000001:shh').toString('base64')}`);
        assert.equal(token.headers['Content-Type'], 'application/x-www-form-urlencoded');
        assert.deepEqual(Object.fromEntries(new URLSearchParams(token.body)), {
            grant_type: 'authorization_code',
            code: 'the-code',
            redirect_uri: credentials.callbackUrl,
        });
        assert.ok(token.signal instanceof AbortSignal);
        assert.equal(meUrl, 'https://discord.com/api/v10/users/@me');
        assert.deepEqual(me.headers, { Authorization: 'Bearer at' });
        assert.ok(me.signal instanceof AbortSignal);
    });

    test('falls back to the username, and gives nothing for any answer it cannot trust', async () => {
        const plain = oauth([
            json(200, { access_token: 'at' }),
            json(200, { id: ID, username: 'va', global_name: null }),
        ]);
        assert.deepEqual(await plain.client.identify(credentials, 'c'), { id: ID, username: 'va', avatarUrl: null });
        const cases = [
            [json(401, {})],
            [json(200, { token: 'x' })],
            [json(200, { access_token: '' })],
            [json(200, { access_token: 'at' }), json(401, {})],
            [json(200, { access_token: 'at' }), json(200, { id: 'abc', username: 'va' })],
            [json(200, { access_token: 'at' }), json(200, { id: ID, username: '' })],
        ];
        for (const answers of cases) {
            const { client, calls } = oauth([...answers]);
            assert.equal(await client.identify(credentials, 'c'), null);
            assert.equal(calls.length, answers.length);
        }
    });

    test('the authorize address asks only to identify', () => {
        const url = new URL(authorizeUrl(credentials, 'st'));
        assert.equal(url.searchParams.get('scope'), 'identify');
        assert.equal(url.searchParams.get('redirect_uri'), credentials.callbackUrl);
    });
});

describe('session cookie', () => {
    test('is a __Host- cookie when it can only travel over HTTPS', async () => {
        const { cookieName, PLAIN_COOKIE, SECURE_COOKIE } = await import('../../API/access/session.ts');
        assert.equal(cookieName({ secureCookie: true }), '__Host-sekai.sid');
        assert.equal(cookieName({ secureCookie: false }), 'sekai.sid');
        assert.deepEqual([SECURE_COOKIE, PLAIN_COOKIE], ['__Host-sekai.sid', 'sekai.sid']);
    });
});
