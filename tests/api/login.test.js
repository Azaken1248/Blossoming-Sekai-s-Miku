import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import session from 'express-session';
import request from 'supertest';
import { issueKey } from '../support/keys.js';
import { captureLogs } from '../support/logs.js';
import {
    SITE,
    MANAGER_ROLE,
    MEMBER,
    STAFF,
    OUTSIDER,
    STRANGER,
    LOGIN_ENV,
    discord,
    sessions,
    startLogin,
    logIn,
    csrfOf,
    app,
    User,
    logs,
    useLoginWorld,
} from '../support/loginWorld.js';

useLoginWorld('sekai_api_login');

describe('logging in with Discord', () => {
    test('sends the browser to Discord asking only to identify, with a fresh state', async () => {
        const { response, state } = await startLogin(request.agent(app));
        const target = new URL(response.headers.location);
        assert.equal(`${target.origin}${target.pathname}`, 'https://discord.com/oauth2/authorize');
        assert.deepEqual(Object.fromEntries(target.searchParams), {
            client_id: LOGIN_ENV.DISCORD_CLIENT_ID,
            redirect_uri: 'https://api.test/auth/discord/callback',
            response_type: 'code',
            scope: 'identify',
            state,
            prompt: 'none',
        });
        assert.match(state, /^[\w-]{43}$/);
        assert.equal(response.headers['cache-control'], 'no-store');
        const cookie = response.headers['set-cookie'][0];
        assert.match(cookie, /^sekai\.sid=/);
        assert.match(cookie, /HttpOnly/);
        assert.match(cookie, /SameSite=Lax/);
        assert.match(cookie, /Path=\//);
        assert.doesNotMatch(cookie, /Domain=/);
    });

    test('signs an onboarded member in, starts a new session and returns them where they were', async () => {
        const agent = request.agent(app);
        const { response, state } = await startLogin(agent, '/profile/100000000000000001');
        const before = response.headers['set-cookie'][0].split(';')[0];
        const callback = await agent.get(`/auth/discord/callback?code=${MEMBER}&state=${state}`).expect(302);
        assert.equal(callback.headers.location, `${SITE}/profile/100000000000000001`);
        assert.notEqual(callback.headers['set-cookie'][0].split(';')[0], before);
        const me = await agent.get('/auth/me').expect(200);
        assert.deepEqual(
            { ...me.body.data, csrfToken: typeof me.body.data.csrfToken },
            {
                id: MEMBER,
                username: 'Member One',
                avatarUrl: `https://cdn.discordapp.com/avatars/${MEMBER}/a_hash.gif?size=512`,
                role: 'member',
                csrfToken: 'string',
                visibility: 'private',
            },
        );
        assert.deepEqual(
            logs.lines.filter((line) => line.event === 'auth.login').map(({ userId, role }) => [userId, role]),
            [[MEMBER, 'member']],
        );
        assert.equal(await sessions().countDocuments(), 1);
    });

    test('signs a manager in as staff even without a member record', async () => {
        const { agent } = await logIn(STAFF);
        const me = await agent.get('/auth/me').expect(200);
        assert.deepEqual(
            [me.body.data.role, me.body.data.visibility, me.body.data.username, me.body.data.avatarUrl],
            ['staff', null, 'user3', null],
        );
    });

    test('sends anywhere but a plain path on the site back to the home page', async () => {
        for (const unsafe of ['https://evil.test', '//evil.test', '/\\evil.test', `/${'a'.repeat(200)}`]) {
            const { callback } = await logIn(MEMBER, unsafe);
            assert.equal(callback.headers.location, `${SITE}/`, unsafe);
        }
    });

    test('turns away people who are not onboarded crew, or not in the server', async () => {
        for (const discordId of [OUTSIDER, STRANGER]) {
            const { agent, callback } = await logIn(discordId);
            assert.equal(callback.headers.location, `${SITE}/?login=denied`);
            await agent.get('/auth/me').expect(401);
        }
        await User.updateOne({ discordId: MEMBER }, { isDeboarded: true });
        assert.equal((await logIn(MEMBER)).callback.headers.location, `${SITE}/?login=denied`);
        assert.equal(logs.lines.filter((line) => line.event === 'auth.login_denied').length, 3);
    });

    test('asks to try again later when the server cannot be checked', async () => {
        discord.down = true;
        const { agent, callback } = await logIn(MEMBER);
        assert.equal(callback.headers.location, `${SITE}/?login=unavailable`);
        await agent.get('/auth/me').expect(401);
    });

    test('fails safely on a cancelled login, a bad state, a missing code or a Discord error', async () => {
        const agent = request.agent(app);
        let { state } = await startLogin(agent);
        const cancelled = await agent.get(`/auth/discord/callback?error=access_denied&state=${state}`);
        assert.equal(cancelled.headers.location, `${SITE}/?login=cancelled`);
        ({ state } = await startLogin(agent));
        const reused = await agent.get(`/auth/discord/callback?code=${MEMBER}&state=${state}x`);
        assert.equal(reused.headers.location, `${SITE}/?login=failed`);
        const replay = await agent.get(`/auth/discord/callback?code=${MEMBER}&state=${state}`);
        assert.equal(replay.headers.location, `${SITE}/?login=failed`, 'a state works once only');
        const fresh = await request(app).get(`/auth/discord/callback?code=${MEMBER}&state=${state}`);
        assert.equal(fresh.headers.location, `${SITE}/?login=failed`, 'and only in the browser that started');
        ({ state } = await startLogin(agent));
        assert.equal(
            (await agent.get(`/auth/discord/callback?state=${state}`)).headers.location,
            `${SITE}/?login=failed`,
        );
        discord.tokenFails = true;
        ({ state } = await startLogin(agent));
        const refused = await agent.get(`/auth/discord/callback?code=${MEMBER}&state=${state}`);
        assert.equal(refused.headers.location, `${SITE}/?login=failed`);
        discord.tokenFails = false;
        discord.userThrows = true;
        ({ state } = await startLogin(agent));
        const thrown = await agent.get(`/auth/discord/callback?code=${MEMBER}&state=${state}`);
        assert.equal(thrown.headers.location, `${SITE}/?login=failed`);
        assert.deepEqual(
            logs.lines.filter((line) => line.event === 'auth.login_failed').map((line) => line.reason),
            ['state', 'state', 'state', 'code', 'identity', 'identity'],
        );
        assert.ok(logs.events().includes('auth.discord_unavailable'));
        await agent.get('/auth/me').expect(401);
    });

    test('fails with a 500 rather than half a login when the session store fails', async (t) => {
        const logs = captureLogs(t);
        const broken = (name) =>
            t.mock.method(session.Session.prototype, name, function fail(callback) {
                callback(new Error(`store ${name} failed`));
            });
        const saving = broken('save');
        const begun = await request(app).get('/auth/discord/login');
        assert.deepEqual([begun.status, begun.body.code], [500, 'INTERNAL']);
        saving.mock.restore();
        const agent = request.agent(app);
        const { state } = await startLogin(agent);
        broken('regenerate');
        const callback = await agent.get(`/auth/discord/callback?code=${MEMBER}&state=${state}`);
        assert.equal(callback.status, 500);
        assert.deepEqual(
            logs.lines.filter((line) => line.event === 'api.failed').map((line) => line.err.message),
            ['store save failed', 'store regenerate failed'],
        );
    });

    test('answers unknown auth routes as problems', async () => {
        const response = await request(app).get('/auth/nothing');
        assert.deepEqual([response.status, response.body.code], [404, 'NOT_FOUND']);
    });
});

describe('a session', () => {
    test('logs out only with the CSRF token, from an allowed origin', async () => {
        const { agent } = await logIn(MEMBER);
        const token = await csrfOf(agent);
        const attempts = [
            agent.post('/auth/logout').set('origin', SITE),
            agent.post('/auth/logout').set('origin', SITE).set('x-csrf-token', `${token}x`),
            agent.post('/auth/logout').set('origin', 'https://evil.test').set('x-csrf-token', token),
            agent.post('/auth/logout').set('x-csrf-token', token),
        ];
        for (const attempt of attempts) {
            const refused = await attempt;
            assert.deepEqual([refused.status, refused.body.code], [403, 'CSRF_FAILED']);
        }
        const out = await agent.post('/auth/logout').set('origin', SITE).set('x-csrf-token', token).expect(204);
        assert.match(out.headers['set-cookie'][0], /^sekai\.sid=;/);
        await agent.get('/auth/me').expect(401);
        assert.equal(await sessions().countDocuments(), 0);
        assert.ok(logs.events().includes('auth.logout'));
    });

    test('a store failure while logging out is a 500, and the session stays', async (t) => {
        captureLogs(t);
        const { agent } = await logIn(MEMBER);
        const token = await csrfOf(agent);
        t.mock.method(session.Session.prototype, 'destroy', function fail(callback) {
            callback(new Error('store destroy failed'));
        });
        const out = await agent.post('/auth/logout').set('origin', SITE).set('x-csrf-token', token);
        assert.equal(out.status, 500);
        assert.equal(await sessions().countDocuments(), 1);
    });

    test('cannot log out what is not there', async () => {
        const response = await request(app).post('/auth/logout').set('origin', SITE);
        assert.deepEqual([response.status, response.body.code], [401, 'LOGIN_REQUIRED']);
    });

    test('is checked against the server again after ten minutes', async () => {
        const { agent } = await logIn(MEMBER);
        const age = () => sessions().updateMany({}, { $set: { 'session.user.checkedAt': 0 } });
        await age();
        discord.down = true;
        await agent.get('/auth/me').expect(200);
        assert.ok(logs.events().includes('auth.recheck_deferred'));
        discord.down = false;
        discord.guild.set(MEMBER, [MANAGER_ROLE]);
        await age();
        assert.equal((await agent.get('/auth/me').expect(200)).body.data.role, 'staff');
        discord.guild.delete(MEMBER);
        await agent.get('/auth/me').expect(200);
        await age();
        await agent.get('/auth/me').expect(401);
        assert.equal(await sessions().countDocuments(), 0);
        assert.deepEqual(
            logs.lines.filter((line) => line.event === 'auth.session_ended').map((line) => line.reason),
            ['membership'],
        );
    });

    test('ends after its lifetime however active it is', async () => {
        const { agent } = await logIn(MEMBER);
        await sessions().updateMany({}, { $set: { 'session.user.loginAt': Date.now() - 30 * 24 * 60 * 60 * 1000 } });
        await agent.get('/auth/me').expect(401);
        assert.deepEqual(
            logs.lines.filter((line) => line.event === 'auth.session_ended').map((line) => line.reason),
            ['expired'],
        );
    });

    test('sets its own profile public or private, with the CSRF token', async () => {
        const { agent } = await logIn(MEMBER);
        const token = await csrfOf(agent);
        const put = (body, headers = { origin: SITE, 'x-csrf-token': token }) =>
            agent.put('/api/v1/me/visibility').set(headers).send(body);
        assert.deepEqual((await put({ visibility: 'public' }).expect(200)).body, { data: { visibility: 'public' } });
        assert.equal((await User.findOne({ discordId: MEMBER }).lean()).profileVisibility, 'public');
        assert.equal((await put({ visibility: 'secret' })).body.code, 'VALIDATION_FAILED');
        assert.equal((await put({ visibility: 'private' }, { origin: SITE })).body.code, 'CSRF_FAILED');
        const plain = await agent
            .put('/api/v1/me/visibility')
            .set({ origin: SITE, 'x-csrf-token': token, 'content-type': 'text/plain' })
            .send('visibility=private');
        assert.equal(plain.status, 415);
    });

    test('cannot set visibility without a member record, or with only a key', async () => {
        const { agent } = await logIn(STAFF);
        const token = await csrfOf(agent);
        const staff = await agent
            .put('/api/v1/me/visibility')
            .set({ origin: SITE, 'x-csrf-token': token })
            .send({ visibility: 'public' });
        assert.deepEqual([staff.status, staff.body.code], [404, 'MEMBER_NOT_FOUND']);
        const { token: key } = await issueKey();
        const keyed = await request(app)
            .put('/api/v1/me/visibility')
            .set('x-api-key', key)
            .send({ visibility: 'public' });
        assert.deepEqual([keyed.status, keyed.body.code], [401, 'LOGIN_REQUIRED']);
    });

    test('is allowed across origins only for the site, with credentials', async () => {
        const preflight = await request(app)
            .options('/api/v1/me/visibility')
            .set('origin', SITE)
            .set('access-control-request-method', 'PUT')
            .set('access-control-request-headers', 'content-type,x-csrf-token');
        assert.deepEqual(
            [
                preflight.headers['access-control-allow-origin'],
                preflight.headers['access-control-allow-credentials'],
                preflight.headers['access-control-allow-methods'],
                preflight.headers['access-control-allow-headers'],
            ],
            [SITE, 'true', 'GET,POST,PUT,DELETE,OPTIONS', 'Content-Type,x-api-key,x-csrf-token,Idempotency-Key'],
        );
        const foreign = await request(app).get('/api/v1/users').set('origin', 'https://evil.test');
        assert.equal(foreign.headers['access-control-allow-origin'], undefined);
    });
});
