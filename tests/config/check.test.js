import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
    ConfigInvalidError,
    findConfigProblems,
    findConfigWarnings,
    LOGIN_VARIABLES,
    NEEDS,
    requireValidConfig,
    RETIRED,
} from '../../Config/check.ts';
import { processEnvironment } from '../../Config/environment.ts';
import { startOrExit } from '../../Config/start.ts';
import { GUILD_ENV } from './settings.js';
import { captureLogs } from '../support/logs.js';

const MONGO_URI = 'mongodb://127.0.0.1:27017/sekai';
const SECRET = 's'.repeat(40);
const BOT = { ...GUILD_ENV, MONGO_URI, BOT_TOKEN: SECRET, GUILD_ID: '100000000000000001' };
const API = { ...GUILD_ENV, MONGO_URI, NODE_ENV: 'production', PORT: '2019' };
const LOGIN = {
    DISCORD_CLIENT_ID: '100000000000000002',
    DISCORD_CLIENT_SECRET: SECRET,
    SESSION_SECRET: SECRET,
    API_PUBLIC_URL: 'https://sekaiapi.azaken.com',
};
const BACKUP = { MONGO_URI, BACKUP_DIR: '/backups' };

describe('findConfigProblems', () => {
    test('nothing to report for a complete environment', () => {
        assert.deepEqual(findConfigProblems('bot', BOT), []);
        assert.deepEqual(findConfigProblems('api', API), []);
        assert.deepEqual(findConfigProblems('backup', BACKUP), []);
    });

    test('the backup accepts a copy folder, a mirror and developers to alert', () => {
        const full = {
            ...BACKUP,
            BACKUP_COPY_DIR: '/copies',
            MIRROR_URI: 'mongodb+srv://cluster.example/sekai_mirror',
            DEV_USER_IDS: '100000000000000001, 100000000000000002',
            BOT_TOKEN: SECRET,
        };
        assert.deepEqual(findConfigProblems('backup', full), []);
    });

    test('the backup refuses a mirror that is the live database', () => {
        assert.deepEqual(findConfigProblems('backup', { ...BACKUP, MIRROR_URI: ` ${MONGO_URI} ` }), [
            'MIRROR_URI: must not be the same as MONGO_URI',
        ]);
    });

    test('the backup needs the bot token to alert developers', () => {
        assert.deepEqual(findConfigProblems('backup', { ...BACKUP, DEV_USER_IDS: '100000000000000001' }), [
            'BOT_TOKEN: must be set when DEV_USER_IDS is set, so failures can be sent',
        ]);
    });

    test('the backup rejects developer ids that are not Discord ids', () => {
        assert.deepEqual(findConfigProblems('backup', { ...BACKUP, DEV_USER_IDS: '1,abc', BOT_TOKEN: SECRET }), [
            'DEV_USER_IDS: must be Discord ids (17 to 20 digits) separated by commas',
        ]);
    });

    test('only the backup checks the mirror and the developer list', () => {
        assert.deepEqual(findConfigProblems('keys', { MONGO_URI, MIRROR_URI: MONGO_URI, DEV_USER_IDS: '1' }), []);
    });

    test('each process asks only for what it uses', () => {
        assert.deepEqual(findConfigProblems('backup', { ...BACKUP, PORT: 'x', BOT_TOKEN: '' }), []);
        assert.deepEqual(findConfigProblems('bot', { ...BOT, PORT: 'x' }), []);
        assert.deepEqual(findConfigProblems('api', { ...API, NODE_ENV: 'development' }), []);
        assert.deepEqual(findConfigProblems('keys', { MONGO_URI, BOT_TOKEN: '', PORT: 'x' }), []);
        assert.deepEqual(findConfigProblems('migrate', { ...BACKUP, PORT: 'x', BOT_TOKEN: '' }), []);
        assert.deepEqual(findConfigProblems('migrate', { MONGO_URI }), ['BACKUP_DIR: must be set']);
        assert.deepEqual(NEEDS, {
            bot: {
                required: ['MONGO_URI', 'BOT_TOKEN', 'GUILD_ID'],
                optional: ['NODE_ENV', 'LOG_LEVEL', 'SENTRY_DSN', 'BOT_HEALTH_PORT'],
                guild: true,
            },
            api: {
                required: ['MONGO_URI'],
                optional: [
                    'NODE_ENV',
                    'LOG_LEVEL',
                    'SENTRY_DSN',
                    'BOT_TOKEN',
                    'GUILD_ID',
                    'PORT',
                    'HOST',
                    'CORS_ORIGINS',
                    'FRONTEND_URL',
                    'RATE_LIMIT_READS',
                    'RATE_LIMIT_WRITES',
                    'API_WORKERS',
                    'REDIS_URL',
                    'READ_ACCESS',
                    'SESSION_DAYS',
                    'SESSION_SECRET',
                    'DISCORD_CLIENT_ID',
                    'DISCORD_CLIENT_SECRET',
                    'API_PUBLIC_URL',
                ],
                guild: true,
            },
            backup: {
                required: ['MONGO_URI', 'BACKUP_DIR'],
                optional: [
                    'NODE_ENV',
                    'LOG_LEVEL',
                    'SENTRY_DSN',
                    'BACKUP_COPY_DIR',
                    'MIRROR_URI',
                    'DEV_USER_IDS',
                    'BOT_TOKEN',
                ],
                guild: false,
            },
            keys: {
                required: ['MONGO_URI'],
                optional: ['NODE_ENV', 'LOG_LEVEL'],
                guild: false,
            },
            migrate: {
                required: ['MONGO_URI', 'BACKUP_DIR'],
                optional: ['NODE_ENV', 'LOG_LEVEL', 'MIGRATE_MONGO_URI'],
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

    test('login needs all four of its settings, or none', () => {
        assert.deepEqual(LOGIN_VARIABLES, [
            'DISCORD_CLIENT_ID',
            'DISCORD_CLIENT_SECRET',
            'SESSION_SECRET',
            'API_PUBLIC_URL',
        ]);
        assert.deepEqual(findConfigProblems('api', { ...API, ...LOGIN }), []);
        const together = '(DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, SESSION_SECRET, API_PUBLIC_URL)';
        assert.deepEqual(findConfigProblems('api', { ...API, ...LOGIN, SESSION_SECRET: ' ', API_PUBLIC_URL: '' }), [
            `SESSION_SECRET: must be set with the other login settings ${together}`,
            `API_PUBLIC_URL: must be set with the other login settings ${together}`,
        ]);
        assert.deepEqual(findConfigProblems('bot', { ...BOT, DISCORD_CLIENT_ID: '100000000000000002' }), []);
    });

    test('gated reads need login and the bot token to check members', () => {
        assert.deepEqual(findConfigProblems('api', { ...API, READ_ACCESS: 'gated' }), [
            'DISCORD_CLIENT_ID: must be set when READ_ACCESS is gated',
            'DISCORD_CLIENT_SECRET: must be set when READ_ACCESS is gated',
            'SESSION_SECRET: must be set when READ_ACCESS is gated',
            'API_PUBLIC_URL: must be set when READ_ACCESS is gated',
            'BOT_TOKEN: must be set when READ_ACCESS is gated',
            'GUILD_ID: must be set when READ_ACCESS is gated',
        ]);
        const ready = { ...API, ...LOGIN, READ_ACCESS: 'gated', BOT_TOKEN: SECRET, GUILD_ID: '100000000000000001' };
        assert.deepEqual(findConfigProblems('api', ready), []);
        assert.deepEqual(findConfigProblems('backup', { ...BACKUP, READ_ACCESS: 'gated' }), []);
    });

    test('warns that API_KEY is no longer read, without failing', () => {
        const retired =
            'API_KEY: is no longer read; API keys are stored in the database, create one with npm run keys -- create';
        assert.deepEqual(findConfigWarnings('api', { ...API, API_KEY: SECRET }), [retired]);
        assert.deepEqual(findConfigProblems('api', { ...API, API_KEY: SECRET }), []);
        assert.deepEqual(findConfigWarnings('api', { ...API, API_KEY: ' ' }), []);
        assert.deepEqual(findConfigWarnings('bot', { ...BOT, API_KEY: SECRET }), []);
        assert.deepEqual(findConfigWarnings('bot', { ...BOT, CARD_SERVICE_URL: 'https://sekaicard.azaken.com' }), [
            'CARD_SERVICE_URL: is no longer read; Miku draws /card itself',
        ]);
        assert.deepEqual(findConfigWarnings('api', { ...API, CARD_SERVICE_URL: 'x' }), []);
        assert.deepEqual(RETIRED.CARD_SERVICE_URL, { by: 'bot', note: 'is no longer read; Miku draws /card itself' });
        assert.ok(Array.isArray(findConfigWarnings('api')));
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
        const logs = captureLogs(t);
        startOrExit('backup', BACKUP);
        assert.equal(exit.mock.callCount(), 0);
        assert.deepEqual(logs.lines, []);
    });

    test('warns about a retired setting and carries on', (t) => {
        const exit = t.mock.method(process, 'exit', () => {});
        const logs = captureLogs(t);
        startOrExit('api', { ...API, API_KEY: SECRET });
        assert.equal(exit.mock.callCount(), 0);
        assert.deepEqual(
            logs.lines.map(({ level, event, warnings }) => [level, event, warnings.length]),
            [['warn', 'config.retired', 1]],
        );
        assert.ok(!JSON.stringify(logs.lines).includes(SECRET));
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
        const cleared = ['MONGO_URI', 'BOT_TOKEN', 'GUILD_ID', 'BACKUP_DIR', 'API_KEY', 'NODE_ENV', 'READ_ACCESS'];
        for (const name of [...cleared, ...LOGIN_VARIABLES]) {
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
        assert.match(stdout, /^Checking .*\.env\nbot: ok\napi: ok\nbackup: ok\nkeys: ok\nmigrate: ok\n$/);
        await rm(cwd, { recursive: true });
    });

    test('prints a retired setting as a warning and still exits 0', async () => {
        const cwd = await mkdtemp(path.join(os.tmpdir(), 'sekai-check-'));
        const { stdout } = await run(process.execPath, [script], {
            cwd,
            env: clean({
                ...GUILD_ENV,
                MONGO_URI,
                BOT_TOKEN: SECRET,
                GUILD_ID: '100000000000000001',
                BACKUP_DIR: '/backups',
                API_KEY: SECRET,
            }),
        });
        assert.match(stdout, /\napi: warning - API_KEY: is no longer read; .*\napi: ok\n/);
        assert.ok(!stdout.includes(SECRET));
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

describe('processEnvironment', () => {
    test('is the environment of this process', () => {
        assert.equal(processEnvironment(), process.env);
    });
});
