import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
    API_SCOPES,
    hashSecret,
    KEY_NAME_MAX,
    keyToken,
    parseKeyName,
    parseScopes,
    readKeyToken,
    secretMatches,
} from '../../Utils/domain/apiKeys.ts';

const ID = '0123456789abcdef01234567';
const SECRET = `${'A-b_'.repeat(10)}xyz`;

describe('api keys', () => {
    test('a key is miku_, the id and the secret, and reads back into its parts', () => {
        const token = keyToken({ id: ID, secret: SECRET });
        assert.equal(token, `miku_${ID}_${SECRET}`);
        assert.deepEqual(readKeyToken(token), { id: ID, secret: SECRET });
    });

    test('anything else is not a key', () => {
        for (const token of [
            '',
            'k'.repeat(40),
            `miku_${ID}_${SECRET}x`,
            `miku_${ID}_${SECRET.slice(1)}`,
            `miku_${ID.toUpperCase()}_${SECRET}`,
            `miku_${ID.slice(1)}_${SECRET}`,
            `mikux${ID}_${SECRET}`,
            `x miku_${ID}_${SECRET}`,
            `miku_${ID}_${SECRET.slice(1)}!`,
        ]) {
            assert.equal(readKeyToken(token), null, token);
        }
    });

    test('only the SHA-256 of the secret is kept, and checked in constant time', () => {
        const stored = hashSecret(SECRET);
        assert.equal(stored, createHash('sha256').update(SECRET).digest('hex'));
        assert.equal(secretMatches(SECRET, stored), true);
        assert.equal(secretMatches(`${SECRET}x`, stored), false);
        assert.equal(secretMatches(SECRET, stored.slice(2)), false);
    });

    test('scopes are read and write, given as a list in any order', () => {
        assert.deepEqual(API_SCOPES, ['read', 'write']);
        assert.deepEqual(parseScopes('write, read,read'), ['read', 'write']);
        assert.deepEqual(parseScopes('read'), ['read']);
        assert.throws(() => parseScopes('read,admin'), {
            name: 'RangeError',
            message: 'Unknown scope: admin. Use read, write',
        });
        assert.throws(() => parseScopes('admin,read,root'), { message: 'Unknown scope: admin, root. Use read, write' });
        assert.throws(() => parseScopes(' , '), {
            name: 'RangeError',
            message: 'Give at least one scope: read, write',
        });
    });

    test('a key name is short and printable', () => {
        assert.equal(KEY_NAME_MAX, 64);
        assert.equal(parseKeyName('  website vercel '), 'website vercel');
        assert.equal(parseKeyName('ops@azabuntu:cron/backup-1.v2'), 'ops@azabuntu:cron/backup-1.v2');
        assert.equal(parseKeyName('a'.repeat(64)), 'a'.repeat(64));
        for (const bad of ['', '   ', 'a'.repeat(65), 'tab\there', 'emoji 🌸', '<x>']) {
            assert.throws(
                () => parseKeyName(bad),
                {
                    name: 'RangeError',
                    message: 'A key name is 1 to 64 letters, digits, spaces or . _ - @ : / characters',
                },
                bad,
            );
        }
    });
});
