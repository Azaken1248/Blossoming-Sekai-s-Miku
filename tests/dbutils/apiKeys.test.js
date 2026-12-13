import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { MISSING, NOW, at, useRepositories } from './repositorySupport.js';

useRepositories();

const store = async () => {
    const { default: ApiKey } = await import('../../DB/Schemas/apiKey.ts');
    const { createApiKeyRepository, LAST_USED_STEP } = await import('../../Utils/DBUtils/apiKeys.ts');
    let now = NOW;
    return {
        ApiKey,
        LAST_USED_STEP,
        later: (offset) => {
            now = at(offset);
        },
        keys: createApiKeyRepository({ keys: ApiKey, clock: { now: () => now } }),
    };
};

const fresh = (keys, name = 'website', scopes = ['read', 'write']) =>
    keys.insert({ id: keys.newId(), name, scopes, hash: 'h'.repeat(64) });

describe('api keys', () => {
    test('stores a key under the id it was given, in the apikeys collection, and finds it again', async () => {
        const { keys, ApiKey } = await store();
        const id = keys.newId();
        assert.match(id, /^[0-9a-f]{24}$/);
        assert.notEqual(keys.newId(), id);
        const created = await keys.insert({ id, name: 'website', scopes: ['read'], hash: 'h'.repeat(64) });
        assert.deepEqual(created, {
            id,
            name: 'website',
            scopes: ['read'],
            hash: 'h'.repeat(64),
            createdAt: NOW,
            lastUsedAt: null,
            revokedAt: null,
        });
        assert.deepEqual(await keys.find(id), created);
        assert.equal(ApiKey.collection.collectionName, 'apikeys');
    });

    test('refuses a scope that does not exist, and finds nothing for a missing or malformed id', async () => {
        const { keys } = await store();
        await assert.rejects(keys.insert({ id: keys.newId(), name: 'x', scopes: ['admin'], hash: 'h' }));
        assert.equal(await keys.find(MISSING), null);
        assert.equal(await keys.find('not-an-id'), null);
    });

    test('lists keys oldest first', async () => {
        const { keys, later } = await store();
        const first = await fresh(keys, 'first');
        later(1000);
        const second = await fresh(keys, 'second');
        assert.deepEqual(
            (await keys.list()).map((key) => key.id),
            [first.id, second.id],
        );
    });

    test('revokes a key once', async () => {
        const { keys, later } = await store();
        const key = await fresh(keys);
        later(5000);
        const revoked = await keys.revoke(key.id);
        assert.deepEqual(revoked.revokedAt, at(5000));
        later(9000);
        assert.equal(await keys.revoke(key.id), null);
        assert.deepEqual((await keys.find(key.id)).revokedAt, at(5000));
        assert.equal(await keys.revoke(MISSING), null);
        assert.equal(await keys.revoke('not-an-id'), null);
    });

    test('marks a key used at most once a minute', async () => {
        const { keys, later, LAST_USED_STEP } = await store();
        const key = await fresh(keys);
        assert.equal(LAST_USED_STEP, 60_000);
        await keys.markUsed(key.id);
        assert.deepEqual((await keys.find(key.id)).lastUsedAt, NOW);
        later(LAST_USED_STEP - 1);
        await keys.markUsed(key.id);
        assert.deepEqual((await keys.find(key.id)).lastUsedAt, NOW);
        later(LAST_USED_STEP);
        await keys.markUsed(key.id);
        assert.deepEqual((await keys.find(key.id)).lastUsedAt, at(LAST_USED_STEP));
    });
});

describe('profile visibility', () => {
    const records = async () => {
        const { default: User } = await import('../../DB/Schemas/user.ts');
        const { createVisibilityRecords } = await import('../../Utils/DBUtils/memberVisibility.ts');
        return { User, visibility: createVisibilityRecords({ members: User }) };
    };

    test('is private for a new member and for a record from before the setting existed', async () => {
        const { User, visibility } = await records();
        await User.create({ discordId: '11', username: 'new' });
        await User.collection.insertOne({ discordId: '12', username: 'old' }, { bypassDocumentValidation: true });
        assert.equal(await visibility.visibility('11'), 'private');
        assert.equal(await visibility.visibility('12'), 'private');
        assert.equal(await visibility.visibility('13'), null);
    });

    test('is set by an active member only', async () => {
        const { User, visibility } = await records();
        await User.create({ discordId: '11', username: 'active' });
        await User.create({ discordId: '12', username: 'gone', isDeboarded: true });
        assert.equal(await visibility.setVisibility('11', 'public'), true);
        assert.equal(await visibility.visibility('11'), 'public');
        assert.equal(await visibility.setVisibility('11', 'public'), true);
        assert.equal(await visibility.setVisibility('12', 'public'), false);
        assert.equal(await visibility.visibility('12'), 'private');
        assert.equal(await visibility.setVisibility('13', 'public'), false);
        await assert.rejects(User.create({ discordId: '14', username: 'x', profileVisibility: 'friends' }));
    });
});
