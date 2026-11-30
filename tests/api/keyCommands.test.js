import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { runKeyCommand, USAGE } from '../../API/keys/cli.ts';
import { DomainError } from '../../Utils/domain/errors.ts';

const KEY = {
    id: '0123456789abcdef01234567',
    name: 'website',
    scopes: ['read', 'write'],
    createdAt: new Date('2026-11-30T10:00:00Z'),
    lastUsedAt: null,
    revokedAt: null,
};

const run = async (args, keys = {}) => {
    const lines = [];
    const errors = [];
    const calls = [];
    const service = {
        create: async (name, scopes) => {
            calls.push(['create', name, scopes]);
            return { key: KEY, token: 'miku_token' };
        },
        list: async () => [],
        revoke: async (id) => {
            calls.push(['revoke', id]);
            return { ...KEY, revokedAt: new Date('2026-12-01T00:00:00Z') };
        },
        ...keys,
    };
    const code = await runKeyCommand(args, service, {
        log: (line) => lines.push(line),
        error: (line) => errors.push(line),
    });
    return { code, lines, errors, calls };
};

describe('npm run keys', () => {
    test('create prints the key once, after what it is', async () => {
        const { code, lines, calls } = await run(['create', '--name', 'website', '--scopes', 'read,write']);
        assert.equal(code, 0);
        assert.deepEqual(calls, [['create', 'website', 'read,write']]);
        assert.deepEqual(lines, [
            'Created key 0123456789abcdef01234567  website  read+write  created 2026-11-30  last used never  active',
            'Copy the key now. It is shown only this once:',
            'miku_token',
        ]);
    });

    test('list shows every key without its secret, or says there are none', async () => {
        assert.deepEqual((await run(['list'])).lines, ['No keys yet.']);
        const used = {
            ...KEY,
            lastUsedAt: new Date('2026-12-02T08:00:00Z'),
            revokedAt: new Date('2026-12-03T00:00:00Z'),
        };
        const { code, lines } = await run(['list'], { list: async () => [KEY, used] });
        assert.equal(code, 0);
        assert.deepEqual(lines, [
            '0123456789abcdef01234567  website  read+write  created 2026-11-30  last used never  active',
            '0123456789abcdef01234567  website  read+write  created 2026-11-30  last used 2026-12-02  revoked 2026-12-03',
        ]);
    });

    test('revoke names the key it revoked, or says no active key has that id', async () => {
        const done = await run(['revoke', KEY.id]);
        assert.deepEqual(
            [done.code, done.calls, done.lines],
            [
                0,
                [['revoke', KEY.id]],
                [
                    'Revoked key 0123456789abcdef01234567  website  read+write  created 2026-11-30  last used never  revoked 2026-12-01',
                ],
            ],
        );
        const missing = await run(['revoke', KEY.id], {
            revoke: async () => {
                throw new DomainError('API_KEY_NOT_FOUND');
            },
        });
        assert.deepEqual([missing.code, missing.errors], [1, ['No active key has that id.']]);
    });

    test('explains how to use it when the command is wrong', async () => {
        const cases = [
            [[], 'No command given'],
            [['rotate'], 'Unknown command: rotate'],
            [['create', '--name', 'x'], 'create needs --name and --scopes'],
            [['create', '--scopes', 'read'], 'create needs --name and --scopes'],
            [['revoke'], 'revoke needs exactly one key id'],
            [['revoke', 'a', 'b'], 'revoke needs exactly one key id'],
        ];
        for (const [args, message] of cases) {
            const { code, errors, calls } = await run(args);
            assert.deepEqual([code, errors, calls], [1, [message, USAGE], []], args.join(' '));
        }
        const unknown = await run(['create', '--owner', 'x']);
        assert.equal(unknown.code, 1);
        assert.match(unknown.errors[0], /Unknown option '--owner'/);
        assert.equal(unknown.errors[1], USAGE);
        const refused = await run(['create', '--name', 'x', '--scopes', 'admin'], {
            create: async () => {
                throw new RangeError('Unknown scope: admin. Use read, write');
            },
        });
        assert.deepEqual(refused.errors, ['Unknown scope: admin. Use read, write', USAGE]);
    });

    test('usage names every command', () => {
        assert.equal(
            USAGE,
            [
                'Usage:',
                '  npm run keys -- create --name <who uses it> --scopes read,write',
                '  npm run keys -- list',
                '  npm run keys -- revoke <key id>',
            ].join('\n'),
        );
    });
});
