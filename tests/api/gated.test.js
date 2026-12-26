import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { SHARED_CACHE } from '../../API/cachePolicy.ts';
import AuditEvent from '../../DB/Schemas/auditEvent.ts';
import HiatusRequest from '../../DB/Schemas/hiatusRequest.ts';
import { issueKey } from '../support/keys.js';
import {
    SITE,
    MEMBER,
    SHARER,
    STAFF,
    OUTSIDER,
    logIn,
    app,
    User,
    Assignment,
    useLoginWorld,
} from '../support/loginWorld.js';

useLoginWorld('sekai_api_gated');

const pending = async (discordId) => {
    const owner = await User.findOne({ discordId });
    await Assignment.create({
        userId: owner._id,
        discordUserId: discordId,
        roleCategoryId: '1449411540351713503',
        roleName: 'VA',
        taskType: 'skit',
        taskName: 'Skit',
        deadline: new Date(Date.now() + 24 * 60 * 60 * 1000),
        durationMs: 14 * 24 * 60 * 60 * 1000,
    });
};

const withReasons = async (discordId) => {
    await HiatusRequest.create({
        discordId,
        reason: 'Exams',
        channelId: null,
        requestedAt: new Date(),
        status: 'pending',
    });
    const about = { actor: { kind: 'member', id: STAFF }, via: 'slash', target: { discordId }, context: {} };
    await AuditEvent.create({ ...about, at: new Date('2026-01-01'), action: 'hiatus.started', reason: 'Exams' });
    await AuditEvent.create({ ...about, at: new Date('2026-01-02'), action: 'strike.added', reason: 'Late twice' });
};

const reasonsSeen = async (caller, discordId) => {
    const read = async (part) => (await caller.get(`/api/v1/users/${discordId}/${part}`).expect(200)).body.data;
    return [await read('requests'), await read('history')].map((rows) => rows.map(({ reason }) => reason));
};

const listed = async (caller) => (await caller.get('/api/v1/users').expect(200)).body.data.map((u) => u.discordId);

describe('gated reads', () => {
    test('show a logged-out visitor public profiles only, with no search, and ask them to log in for the rest', async () => {
        const visitor = request(app);
        const search = await visitor.get('/api/v1/users');
        assert.deepEqual([search.status, search.body.code], [401, 'LOGIN_REQUIRED']);
        await visitor.get(`/api/v1/users/${SHARER}`).expect(200);
        await visitor.get(`/api/v1/users/${SHARER}/summary`).expect(200);
        for (const path of [
            `/api/v1/users/${MEMBER}`,
            `/api/v1/users/${MEMBER}/summary`,
            `/api/v1/assignments/pending/${MEMBER}`,
            '/api/v1/assignments/overdue',
            '/api/v1/analytics/stats?groupBy=status',
            '/api/v1/analytics/users',
            '/auth/me',
        ]) {
            const response = await visitor.get(path);
            assert.deepEqual([response.status, response.body.code], [401, 'LOGIN_REQUIRED'], path);
        }
        for (const path of ['/api/users', `/api/users/${SHARER}`, '/api/assignments/overdue']) {
            const response = await visitor.get(path);
            assert.deepEqual([response.status, response.body], [401, { error: 'Unauthorized' }], path);
        }
    });

    test('let a member search everyone and open their own and public profiles, but not staff pages', async () => {
        await pending(MEMBER);
        await pending(SHARER);
        await User.create({ discordId: OUTSIDER, username: 'hidden', joinedAt: new Date('2026-01-03'), strikes: 2 });
        const { agent } = await logIn(MEMBER);
        const rows = (await agent.get('/api/v1/users').expect(200)).body.data;
        assert.deepEqual(
            rows.map((row) => [row.discordId, row.profileVisibility, 'strikes' in row]),
            [
                [OUTSIDER, 'private', false],
                [SHARER, 'public', true],
                [MEMBER, 'private', true],
            ],
        );
        assert.deepEqual(Object.keys(rows[0]).sort(), ['avatarUrl', 'discordId', 'profileVisibility', 'username']);
        await agent.get(`/api/v1/users/${MEMBER}`).expect(200);
        await agent.get(`/api/v1/assignments/pending/${MEMBER}`).expect(200);
        await agent.get(`/api/v1/assignments/pending/${SHARER}`).expect(200);
        const other = await agent.get(`/api/v1/users/${OUTSIDER}/summary`);
        assert.deepEqual([other.status, other.body.code], [403, 'PROFILE_PRIVATE']);
        const staff = await agent.get('/api/v1/analytics/users');
        assert.deepEqual([staff.status, staff.body.code], [403, 'STAFF_ONLY']);
        const old = await agent.get('/api/users');
        assert.deepEqual([old.status, old.body], [403, { error: 'Forbidden' }]);
    });

    test('show staff and read keys everything; a key without read sees only public profiles, with no search', async () => {
        await User.create({ discordId: OUTSIDER, username: 'hidden', joinedAt: new Date('2026-01-03') });
        const { agent } = await logIn(STAFF);
        assert.deepEqual(await listed(agent), [OUTSIDER, SHARER, MEMBER]);
        await agent.get(`/api/v1/users/${MEMBER}/summary`).expect(200);
        await agent.get('/api/v1/analytics/stats?groupBy=status').expect(200);
        await agent.get('/api/users').expect(200);
        const reader = await issueKey(['read'], 'reader');
        const keyed = (path) => request(app).get(path).set('x-api-key', reader.token);
        assert.deepEqual(await listed({ get: keyed }), [OUTSIDER, SHARER, MEMBER]);
        await keyed('/api/v1/assignments/overdue').expect(200);
        const writer = await issueKey(['write'], 'writer');
        const writeOnly = (path) => request(app).get(path).set('x-api-key', writer.token);
        const unsearched = await writeOnly('/api/v1/users');
        assert.deepEqual([unsearched.status, unsearched.body.code], [403, 'SCOPE_MISSING']);
        await writeOnly(`/api/v1/users/${SHARER}`).expect(200);
        const refused = await writeOnly('/api/v1/analytics/users');
        assert.deepEqual([refused.status, refused.body.title], [403, 'This key does not have the read scope']);
    });

    test('guard a member stats, tasks, requests and history like the profile itself', async () => {
        await User.create({ discordId: OUTSIDER, username: 'hidden', joinedAt: new Date('2026-01-03') });
        const parts = ['stats', 'tasks', 'requests', 'history'];
        for (const part of parts) {
            const visitor = await request(app).get(`/api/v1/users/${MEMBER}/${part}`);
            assert.deepEqual([visitor.status, visitor.body.code], [401, 'LOGIN_REQUIRED'], part);
            await request(app).get(`/api/v1/users/${SHARER}/${part}`).expect(200);
        }
        const { agent } = await logIn(MEMBER);
        for (const part of parts) {
            await agent.get(`/api/v1/users/${MEMBER}/${part}`).expect(200);
            const other = await agent.get(`/api/v1/users/${OUTSIDER}/${part}`);
            assert.deepEqual([other.status, other.body.code], [403, 'PROFILE_PRIVATE'], part);
        }
    });

    test('show the reasons in requests and history only to the member, staff and read keys', async () => {
        await withReasons(SHARER);
        const visitor = request(app);
        const { agent: other } = await logIn(MEMBER);
        const { agent: own } = await logIn(SHARER);
        const { agent: staff } = await logIn(STAFF);
        const writer = await issueKey(['write'], 'writer');
        const reader = await issueKey(['read'], 'reader');
        const keyed = ({ token }) => ({ get: (path) => request(app).get(path).set('x-api-key', token) });
        const hidden = [[null], [null, null]];
        const shown = [['Exams'], ['Late twice', 'Exams']];
        assert.deepEqual(await reasonsSeen(visitor, SHARER), hidden);
        assert.deepEqual(await reasonsSeen(other, SHARER), hidden);
        assert.deepEqual(await reasonsSeen(keyed(writer), SHARER), hidden);
        assert.deepEqual(await reasonsSeen(own, SHARER), shown);
        assert.deepEqual(await reasonsSeen(staff, SHARER), shown);
        assert.deepEqual(await reasonsSeen(keyed(reader), SHARER), shown);
    });

    test('keep the reasons hidden from visitors while reads are public', async () => {
        process.env.READ_ACCESS = 'public';
        await withReasons(MEMBER);
        assert.deepEqual(await reasonsSeen(request(app), MEMBER), [[null], [null, null]]);
    });

    test('ask a logged-out visitor to log in for a member who does not exist, as for a private one', async () => {
        const response = await request(app).get('/api/v1/users/100000000000000099/summary');
        assert.deepEqual([response.status, response.body.code], [401, 'LOGIN_REQUIRED']);
    });

    test('stay open to everyone while reads are public', async () => {
        process.env.READ_ACCESS = 'public';
        assert.deepEqual(await listed(request(app)), [SHARER, MEMBER]);
        await request(app).get(`/api/v1/users/${MEMBER}/summary`).expect(200);
        await request(app).get('/api/v1/analytics/users').expect(200);
        await request(app).get('/api/users').expect(200);
        const card = await request(app).get(`/api/v1/users/${MEMBER}/card.png`).expect(200);
        assert.equal(card.headers['cache-control'], SHARED_CACHE);
    });
});

describe('share links and cards of a private profile', () => {
    test('show a logged-out visitor a private card and page, without the member details', async () => {
        const visitor = request(app);
        const png = await visitor.get(`/api/v1/users/${MEMBER}/card.png`);
        assert.deepEqual(
            [png.status, png.headers['cache-control'], png.headers['content-type']],
            [403, 'no-store', 'image/png'],
        );
        assert.notEqual(png.body.toString(), 'png-bytes');
        for (const path of [`/share/user/${MEMBER}`, `/api/v1/users/${MEMBER}/share`, `/api/users/share/${MEMBER}`]) {
            const page = await visitor.get(path);
            assert.deepEqual([page.status, page.headers['cache-control']], [403, 'no-store'], path);
            assert.match(page.text, /A private Sekai profile/);
            assert.match(page.text, new RegExp(`${SITE}/profile/${MEMBER}`));
            assert.doesNotMatch(page.text, /member\.one/);
        }
    });

    test('keep a public profile cacheable, and the owner view of a private one out of shared caches', async () => {
        const shared = await request(app).get(`/api/v1/users/${SHARER}/card.png`).expect(200);
        assert.equal(shared.headers['cache-control'], SHARED_CACHE);
        await request(app).get(`/share/user/${SHARER}/card.svg`).expect(404);
        for (const path of [`/share/user/${SHARER}`, `/api/v1/users/${SHARER}/share`]) {
            const page = await request(app).get(path).expect(200);
            assert.equal(page.headers['cache-control'], SHARED_CACHE, path);
        }
        const { agent } = await logIn(MEMBER);
        const own = await agent.get(`/api/v1/users/${MEMBER}/card.png`).expect(200);
        assert.equal(own.headers['cache-control'], 'private, no-store');
        for (const path of [`/share/user/${MEMBER}`, `/api/v1/users/${MEMBER}/share`]) {
            const ownPage = await agent.get(path).expect(200);
            assert.equal(ownPage.headers['cache-control'], 'private, no-store', path);
        }
    });

    test('answer a repeat request for an unchanged card with 304', async () => {
        const first = await request(app).get(`/api/v1/users/${SHARER}/card.png`).expect(200);
        assert.match(first.headers.etag, /^"[0-9a-f]{32}"$/);
        const again = await request(app)
            .get(`/api/v1/users/${SHARER}/card.png`)
            .set('if-none-match', first.headers.etag);
        assert.deepEqual([again.status, again.headers.etag], [304, first.headers.etag]);
        await request(app).get(`/api/v1/users/${SHARER}/card.png`).set('if-none-match', '"other"').expect(200);
    });

    test('still answer a malformed id as not found', async () => {
        await request(app).get('/api/v1/users/not-an-id/card.png').expect(404);
    });
});
