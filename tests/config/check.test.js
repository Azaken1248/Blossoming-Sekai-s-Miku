import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { ConfigInvalidError, findConfigProblems, NEEDS, requireValidConfig } from '../../Config/check.ts';
import { startOrExit } from '../../Config/start.ts';
import { GUILD_ENV } from './settings.js';
import { captureLogs } from '../support/logs.js';

const MONGO_URI = 'mongodb://127.0.0.1:27017/sekai';
const SECRET = 's'.repeat(40);
const BOT = { ...GUILD_ENV, MONGO_URI, BOT_TOKEN: SECRET, GUILD_ID: '100000000000000001' };
const API = { ...GUILD_ENV, MONGO_URI, NODE_ENV: 'production', API_KEY: SECRET, PORT: '2019' };
const BACKUP = { MONGO_URI, BACKUP_DIR: '/backups' };

describe('findConfigProblems', () => {
    test('nothing to report for a complete environment', () => {
        assert.deepEqual(findConfigProblems('bot', BOT), []);
        assert.deepEqual(findConfigProblems('api', API), []);
        assert.deepEqual(findConfigProblems('backup', BACKUP), []);
    });

    test('each process asks only for what it uses', () => {
        assert.deepEqual(findConfigProblems('backup', { ...BACKUP, PORT: 'x', BOT_TOKEN: '' }), []);
        assert.deepEqual(findConfigProblems('bot', { ...BOT, PORT: 'x' }), []);
        assert.deepEqual(findConfigProblems('api', { ...API, NODE_ENV: 'development', API_KEY: '' }), []);
        assert.deepEqual(NEEDS, {
            bot: {
                required: ['MONGO_URI', 'BOT_TOKEN', 'GUILD_ID'],
                optional: ['NODE_ENV', 'LOG_LEVEL', 'SENTRY_DSN', 'CARD_SERVICE_URL', 'BOT_HEALTH_PORT'],
                guild: true,
            },
            api: {
                required: ['MONGO_URI'],
                optional: [
                    'NODE_ENV',
                    'LOG_LEVEL',
                    'SENTRY_DSN',
                    'API_KEY',
                    'BOT_TOKEN',
                    'GUILD_ID',
                    'PORT',
                    'HOST',
                    'CORS_ORIGINS',
                    'FRONTEND_URL',
                    'RATE_LIMIT_READS',
                    'RATE_LIMIT_WRITES',
                ],
                guild: true,
            },
            backup: {
                required: ['MONGO_URI', 'BACKUP_DIR'],
                optional: ['NODE_ENV', 'LOG_LEVEL', 'SENTRY_DSN'],
                guild: false,
            },
        });
    });

    test('the bot and the API need the guild settings', () => {
        for (const kind of ['bot', 'api']) {
            assert.ok(
                findConfigProblems(kind, { MONGO_URI, BOT_TOKEN: SECRET }).includes('LOG_CHANNEL_ID: must be set'),
            );
        }
    });

    test('reports missing required values and the guild settings', () => {
        assert.deepEqual(findConfigProblems('bot', {}), [
            'MONGO_URI: must be set',
            'BOT_TOKEN: must be set',
            'GUILD_ID: must be set',
            'LOG_CHANNEL_ID: must be set',
            'REMINDER_CHANNEL_ID: must be set',
            'APPROVAL_CHANNEL_ID: must be set',
            'OWNER_ROLE_ID: must be set',
            'MANAGER_ROLE_IDS: must be set',
            'ADMIN_USER_IDS: must be set',
            'ROLE_ID_*: needs at least one role',
        ]);
        assert.deepEqual(findConfigProblems('backup', {}), ['MONGO_URI: must be set', 'BACKUP_DIR: must be set']);
    });

    test('reports malformed optional values', () => {
        assert.deepEqual(
            findConfigProblems('api', {
                ...API,
                NODE_ENV: 'staging',
                PORT: '0',
                GUILD_ID: 'guild',
                FRONTEND_URL: 'sekai',
                RATE_LIMIT_WRITES: 'lots',
            }),
            [
                'NODE_ENV: Invalid option: expected one of "development"|"test"|"production"',
                'GUILD_ID: must be a Discord id (17 to 20 digits)',
                'PORT: PORT must be a whole number from 1 to 65535, got "0"',
                'FRONTEND_URL: must be an http or https address',
                'RATE_LIMIT_WRITES: RATE_LIMIT_WRITES must be a whole number above 0, got "lots"',
            ],
        );
    });

    test('never repeats a secret or a database address', () => {
        const problems = findConfigProblems('api', { ...API, MONGO_URI: `postgres://${SECRET}` }).join('\n');
        assert.equal(problems, 'MONGO_URI: must be a mongodb:// or mongodb+srv:// address');
    });

    test('the API needs a key in production', () => {
        assert.deepEqual(findConfigProblems('api', { ...API, API_KEY: ' ' }), [
            'API_KEY: must be set when NODE_ENV is production',
        ]);
        assert.deepEqual(findConfigProblems('bot', { ...BOT, NODE_ENV: 'production' }), []);
        assert.deepEqual(findConfigProblems('backup', { ...BACKUP, NODE_ENV: 'production' }), []);
    });

    test('names the old variable and its replacement', () => {
        assert.deepEqual(
            findConfigProblems('backup', { ...BACKUP, DISCORD_TOKEN: '', SERVER_GUILD_ID: '1', DISCORD_GUILD_ID: '1' }),
            [
                'DISCORD_TOKEN: is no longer read; use BOT_TOKEN',
                'DISCORD_GUILD_ID: is no longer read; use GUILD_ID',
                'SERVER_GUILD_ID: is no longer read; use GUILD_ID',
            ],
        );
    });

    test('reads the process environment by default', () => {
        assert.ok(Array.isArray(findConfigProblems('backup')));
    });
});

describe('requireValidConfig', () => {
    test('passes a valid environment', () => {
        assert.doesNotThrow(() => requireValidConfig('backup', BACKUP));
    });

    test('throws every problem in one error', () => {
        assert.throws(
            () => requireValidConfig('backup', {}),
            (error) => {
                assert.ok(error instanceof ConfigInvalidError);
                assert.equal(error.name, 'ConfigInvalidError');
                assert.deepEqual(error.problems, ['MONGO_URI: must be set', 'BACKUP_DIR: must be set']);
                assert.equal(
                    error.message,
                    'Config for the backup is invalid (secrets are never shown):\n  - MONGO_URI: must be set\n  - BACKUP_DIR: must be set',
                );
                return true;
            },
        );
    });

    test('reads the process environment by default', () => {
        assert.throws(() => requireValidConfig('backup'), ConfigInvalidError);
    });
});

describe('startOrExit', () => {
    test('carries on when the config is valid', (t) => {
        const exit = t.mock.method(process, 'exit', () => {});
        startOrExit('backup', BACKUP);
        assert.equal(exit.mock.callCount(), 0);
    });

    test('prints the problems and exits with status 1', (t) => {
        const exit = t.mock.method(process, 'exit', () => {});
        const logs = captureLogs(t);
        startOrExit('backup', { MONGO_URI });
        assert.deepEqual(
            logs.lines.map(({ level, event, problems, msg }) => ({ level, event, problems, msg })),
            [
                {
                    level: 'fatal',
                    event: 'config.invalid',
                    problems: ['BACKUP_DIR: must be set'],
                    msg: 'Config for the backup is invalid (secrets are never shown):\n  - BACKUP_DIR: must be set',
                },
            ],
        );
        assert.deepEqual(
            exit.mock.calls.map((call) => call.arguments),
            [[1]],
        );
    });

    test('reads the process environment by default', (t) => {
        const exit = t.mock.method(process, 'exit', () => {});
        captureLogs(t);
        startOrExit('backup');
        assert.equal(exit.mock.callCount(), 1);
    });
});

describe('checkConfig script', () => {
    const run = promisify(execFile);
    const script = path.resolve(import.meta.dirname, '../../scripts/checkConfig.js');
    const clean = (extra) => {
        const env = { ...process.env, ...extra };
        for (const name of ['MONGO_URI', 'BOT_TOKEN', 'GUILD_ID', 'BACKUP_DIR', 'API_KEY', 'NODE_ENV']) {
            if (!(name in extra)) env[name] = '';
        }
        return env;
    };

    test('reports each process and exits 0 when all are valid', async () => {
        const cwd = await mkdtemp(path.join(os.tmpdir(), 'sekai-check-'));
        const { stdout } = await run(process.execPath, [script], {
            cwd,
            env: clean({
                ...GUILD_ENV,
                MONGO_URI,
                BOT_TOKEN: SECRET,
                GUILD_ID: '100000000000000001',
                BACKUP_DIR: '/backups',
            }),
        });
        assert.match(stdout, /^Checking .*\.env\nbot: ok\napi: ok\nbackup: ok\n$/);
        await rm(cwd, { recursive: true });
    });

    test('lists the problems by name only and exits 1', async () => {
        const cwd = await mkdtemp(path.join(os.tmpdir(), 'sekai-check-'));
        await assert.rejects(
            run(process.execPath, [script], {
                cwd,
                env: clean({
                    ...GUILD_ENV,
                    MONGO_URI: `postgres://${SECRET}`,
                    BOT_TOKEN: SECRET,
                    GUILD_ID: '100000000000000001',
                    BACKUP_DIR: '/b',
                }),
            }),
            (error) => {
                assert.equal(error.code, 1);
                assert.match(error.stdout, /bot: 1 problem\(s\)\n {2}- MONGO_URI: must be a mongodb/);
                assert.match(error.stdout, /api: 1 problem\(s\)/);
                assert.match(error.stdout, /backup: 1 problem\(s\)/);
                assert.ok(!error.stdout.includes(SECRET));
                return true;
            },
        );
        await rm(cwd, { recursive: true });
    });
});
