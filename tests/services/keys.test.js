import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createApiKeyService } from '../../Services/apiKeyService.ts';
import { createVisibilityService } from '../../Services/visibilityService.ts';
import { hashSecret } from '../../Utils/domain/apiKeys.ts';
import { NOW, refuses } from './fakes.js';

const ID = '0123456789abcdef01234567';
const SECRET = 's'.repeat(43);
const TOKEN = `miku_${ID}_${SECRET}`;

const stored = (extra = {}) => ({
    id: ID,
    name: 'website',
    scopes: ['read', 'write'],
    hash: hashSecret(SECRET),
    createdAt: NOW,
    lastUsedAt: null,
    revokedAt: null,
    ...extra,
});

const world = (found = stored()) => {
    const calls = [];
    const notes = [];
    const keys = {
        newId: () => ID,
        insert: async (key) => {
            calls.push(['insert', key]);
            return stored({ name: key.name, scopes: key.scopes, hash: key.hash });
        },
        find: async (id) => {
            calls.push(['find', id]);
            return found;
        },
        list: async () => [stored(), stored({ id: 'b', revokedAt: NOW })],
        revoke: async (id) => {
            calls.push(['revoke', id]);
            return found && stored({ revokedAt: NOW });
        },
        markUsed: async (id) => {
            calls.push(['markUsed', id]);
        },
    };
    const audit = {
        within: (work) =>
            work((entry) => {
                notes.push(entry);
            }),
    };
    return { service: createApiKeyService({ keys, audit, secret: () => SECRET }), calls, notes };
};

describe('api key service', () => {
    test('creates a key once, keeping only its hash, and records it in the audit trail', async () => {
        const { service, calls, notes } = world();
        const { key, token } = await service.create(' website ', 'write,read');
        assert.equal(token, TOKEN);
        assert.deepEqual(calls, [
            ['insert', { id: ID, name: 'website', scopes: ['read', 'write'], hash: hashSecret(SECRET) }],
        ]);
        assert.equal('hash' in key, false);
        const { hash: _hash, ...visible } = stored();
        assert.deepEqual(key, visible);
        assert.deepEqual(notes, [
            {
                action: 'apikey.created',
                target: { keyId: ID, keyName: 'website' },
                change: { scopes: ['read', 'write'] },
            },
        ]);
    });

    test('refuses a bad name or scope before touching the store', async () => {
        const { service, calls } = world();
        await assert.rejects(service.create('', 'read'), RangeError);
        await assert.rejects(service.create('site', 'admin'), RangeError);
        assert.deepEqual(calls, []);
    });

    test('lists keys without their hashes', async () => {
        const listed = await world().service.list();
        assert.deepEqual(
            listed.map((key) => [key.id, 'hash' in key, key.revokedAt]),
            [
                [ID, false, null],
                ['b', false, NOW],
            ],
        );
    });

    test('revokes a key once and records it; an unknown or revoked key is not found', async () => {
        const { service, notes } = world();
        const revoked = await service.revoke(ID);
        assert.deepEqual([revoked.revokedAt, 'hash' in revoked], [NOW, false]);
        assert.deepEqual(notes, [{ action: 'apikey.revoked', target: { keyId: ID, keyName: 'website' } }]);
        await refuses(world(null).service.revoke(ID), 'API_KEY_NOT_FOUND');
    });

    test('verifies a live key, marking it used, and nothing else', async () => {
        const live = world();
        assert.deepEqual(await live.service.verify(TOKEN), { id: ID, name: 'website', scopes: ['read', 'write'] });
        assert.deepEqual(live.calls, [
            ['find', ID],
            ['markUsed', ID],
        ]);
        assert.equal(await world().service.verify(`miku_${ID}_${'t'.repeat(43)}`), null);
        assert.equal(await world(stored({ revokedAt: NOW })).service.verify(TOKEN), null);
        assert.equal(await world(null).service.verify(TOKEN), null);
        const malformed = world();
        assert.equal(await malformed.service.verify('not-a-key'), null);
        assert.deepEqual(malformed.calls, []);
    });
});

describe('visibility service', () => {
    test('reads and sets a member profile visibility, refusing a member with no active record', async () => {
        const calls = [];
        const records = {
            visibility: async (id) => (id === '1' ? 'public' : null),
            setVisibility: async (id, visibility) => {
                calls.push([id, visibility]);
                return id === '1';
            },
        };
        const service = createVisibilityService({ records });
        assert.equal(await service.of('1'), 'public');
        assert.equal(await service.of('2'), null);
        assert.equal(await service.set('1', 'private'), 'private');
        await refuses(service.set('2', 'public'), 'MEMBER_NOT_FOUND');
        assert.deepEqual(calls, [
            ['1', 'private'],
            ['2', 'public'],
        ]);
    });
});
