import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startDatabase } from '../support/database.js';
import { issueKey } from '../support/keys.js';

let KEY;
const MEMBER = '100000000000000001';
const PROBLEM = 'application/problem+json; charset=utf-8';

let database;
let app;
let User;

before(async () => {
    database = await startDatabase('sekai_api_bodies');
    ({ default: app } = await import('../../API/app.ts'));
    ({ default: User } = await import('../../DB/Schemas/user.ts'));
});

beforeEach(async () => {
    await database.reset();
    KEY = (await issueKey()).token;
});
after(() => database.stop());

const assertProblem = (response, status, code) => {
    assert.equal(response.status, status);
    assert.equal(response.headers['content-type'], PROBLEM);
    assert.equal(response.body.code, code);
    assert.equal(response.body.requestId, response.headers['x-request-id']);
};

describe('request bodies', () => {
    const keyed = (path) => request(app).post(path).set('x-api-key', KEY);
    const OVER_LIMIT = JSON.stringify({ discordId: MEMBER, username: 'x'.repeat(64 * 1024) });

    test('are read only after the key is checked', async () => {
        for (const body of ['{bad', OVER_LIMIT]) {
            const response = await request(app).post('/api/v1/users').type('json').send(body);
            assertProblem(response, 401, 'UNAUTHORIZED');
        }
        const old = await request(app).post('/api/users').type('json').send('{bad').expect(401);
        assert.deepEqual(old.body, { error: 'Unauthorized' });
    });

    test('over 64 kB are refused with 413, and up to it are read', async () => {
        assertProblem(await keyed('/api/v1/users').type('json').send(OVER_LIMIT), 413, 'BODY_TOO_LARGE');
        const near = JSON.stringify({ discordId: MEMBER, username: 'x'.repeat(60 * 1024) });
        const read = await keyed('/api/v1/users').type('json').send(near);
        assertProblem(read, 400, 'VALIDATION_FAILED');
        assert.deepEqual(
            read.body.errors.map(({ path }) => path),
            ['body.username'],
        );
        await keyed('/api/users').type('json').send(OVER_LIMIT).expect(413);
    });

    test('that are not JSON get 415 on v1 and are ignored on the old paths', async () => {
        const form = await keyed('/api/v1/users').type('form').send({ discordId: MEMBER, username: 'va' });
        assertProblem(form, 415, 'UNSUPPORTED_MEDIA_TYPE');
        assertProblem(await keyed('/api/v1/users').type('text').send('hi'), 415, 'UNSUPPORTED_MEDIA_TYPE');
        await keyed('/api/users').type('form').send({ discordId: MEMBER, username: 'va' }).expect(400);
        assert.equal(await User.countDocuments(), 0);
    });
});
