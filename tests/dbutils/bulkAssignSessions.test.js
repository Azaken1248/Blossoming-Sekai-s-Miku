import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { HOUR, NOW, at, useRepositories } from './repositorySupport.js';

useRepositories();

const REQUEST = {
    taskType: 'skit',
    roleName: 'VA',
    taskName: 'Group skit',
    description: 'Lines in the doc',
    durationDays: null,
    extensionDays: 3,
};

const fresh = async () => {
    const { default: BulkAssignSession } = await import('../../DB/Schemas/bulkAssignSession.ts');
    await BulkAssignSession.init();
    const { createBulkAssignSessionRepository } = await import('../../Utils/DBUtils/bulkAssignSessions.ts');
    return { BulkAssignSession, sessions: createBulkAssignSessionRepository({ sessions: BulkAssignSession }) };
};

describe('bulk-assign sessions', () => {
    test('a session opened before a restart is still there after it', async () => {
        const before = await fresh();
        await before.sessions.open('s1', { authorId: '11', request: REQUEST }, at(HOUR));
        const after = await fresh();
        assert.deepEqual(await after.sessions.find('s1', NOW), { authorId: '11', request: REQUEST });
    });

    test('two picks racing on one session take it once', async () => {
        const { sessions } = await fresh();
        await sessions.open('s1', { authorId: '11', request: REQUEST }, at(HOUR));
        const taken = await Promise.all(Array.from({ length: 8 }, () => sessions.take('s1', '11', NOW)));
        assert.deepEqual(taken.filter(Boolean), [{ authorId: '11', request: REQUEST }]);
        assert.equal(await sessions.find('s1', NOW), null);
    });

    test('only the author can take a session, and a refused take leaves it open', async () => {
        const { sessions } = await fresh();
        await sessions.open('s1', { authorId: '11', request: REQUEST }, at(HOUR));
        assert.equal(await sessions.take('s1', '12', NOW), null);
        assert.notEqual(await sessions.find('s1', NOW), null);
    });

    test('a session is expired from its deadline on, before the TTL monitor removes it', async () => {
        const { sessions } = await fresh();
        await sessions.open('s1', { authorId: '11', request: REQUEST }, at(HOUR));
        assert.notEqual(await sessions.find('s1', at(HOUR - 1)), null);
        assert.equal(await sessions.find('s1', at(HOUR)), null);
        assert.equal(await sessions.take('s1', '11', at(HOUR)), null);
        assert.equal(await sessions.find('unknown', NOW), null);
    });

    test('MongoDB deletes sessions once they expire', async () => {
        const { BulkAssignSession } = await fresh();
        const ttl = (await BulkAssignSession.collection.listIndexes().toArray()).find(
            ({ name }) => name === 'expiresAt_1',
        );
        assert.deepEqual([ttl.key, ttl.expireAfterSeconds], [{ expiresAt: 1 }, 0]);
    });
});
