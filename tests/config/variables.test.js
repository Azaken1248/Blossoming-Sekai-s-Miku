import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    rawValue,
    readIdList,
    readVariable,
    RENAMED,
    requiredVariable,
    snowflake,
    splitList,
    VARIABLES,
} from '../../Config/variables.ts';

describe('readIdList', () => {
    test('reads comma separated Discord ids and an empty list when unset', () => {
        assert.deepEqual(readIdList(' 100000000000000001 ,100000000000000002, '), [
            '100000000000000001',
            '100000000000000002',
        ]);
        assert.deepEqual(readIdList(undefined), []);
        assert.deepEqual(readVariable('DEV_USER_IDS', {}), []);
        assert.throws(() => readIdList('100000000000000001,12'), RangeError);
    });
});

describe('readVariable', () => {
    test('treats a blank value as unset and fills in the defaults', () => {
        const blank = { NODE_ENV: ' ', PORT: '', HOST: '  ', RATE_LIMIT_READS: '' };
        assert.equal(readVariable('NODE_ENV', blank), 'development');
        assert.equal(readVariable('PORT', blank), 3000);
        assert.equal(readVariable('HOST', blank), '127.0.0.1');
        assert.equal(readVariable('RATE_LIMIT_READS', blank), 300);
        assert.equal(readVariable('RATE_LIMIT_WRITES', {}), 30);
        assert.equal(readVariable('READ_ACCESS', { READ_ACCESS: ' ' }), 'public');
        assert.equal(readVariable('SESSION_DAYS', { SESSION_DAYS: '' }), 30);
        assert.equal(readVariable('SESSION_SECRET', { SESSION_SECRET: '' }), undefined);
        assert.equal(readVariable('API_PUBLIC_URL', {}), undefined);
    });

    test('shares the port only when told to, and takes a ready file', () => {
        assert.equal(readVariable('SHARE_PORT', {}), false);
        assert.equal(readVariable('SHARE_PORT', { SHARE_PORT: 'false' }), false);
        assert.equal(readVariable('SHARE_PORT', { SHARE_PORT: 'true' }), true);
        assert.equal(VARIABLES.SHARE_PORT.safeParse('yes').success, false);
        assert.equal(readVariable('READY_FILE', { READY_FILE: '' }), undefined);
        assert.equal(readVariable('READY_FILE', { READY_FILE: '/tmp/ready' }), '/tmp/ready');
    });

    test('reads the login and read access settings', () => {
        const env = {
            READ_ACCESS: 'gated',
            SESSION_DAYS: '365',
            SESSION_SECRET: ` ${'s'.repeat(32)} `,
            DISCORD_CLIENT_ID: '100000000000000001',
            DISCORD_CLIENT_SECRET: ' secret ',
            API_PUBLIC_URL: 'https://sekaiapi.azaken.com',
        };
        assert.equal(readVariable('READ_ACCESS', env), 'gated');
        assert.equal(readVariable('SESSION_DAYS', env), 365);
        assert.equal(readVariable('SESSION_DAYS', { SESSION_DAYS: '1' }), 1);
        assert.equal(readVariable('SESSION_SECRET', env), 's'.repeat(32));
        assert.equal(readVariable('DISCORD_CLIENT_ID', env), '100000000000000001');
        assert.equal(readVariable('DISCORD_CLIENT_SECRET', env), 'secret');
        assert.equal(readVariable('API_PUBLIC_URL', env), 'https://sekaiapi.azaken.com');
        for (const days of ['0', '366', '1.5', 'month']) {
            assert.deepEqual(
                VARIABLES.SESSION_DAYS.safeParse(days).error.issues.map((issue) => issue.message),
                [`SESSION_DAYS must be a whole number from 1 to 365, got "${days}"`],
            );
        }
        assert.deepEqual(
            VARIABLES.SESSION_SECRET.safeParse('s'.repeat(31)).error.issues.map((issue) => issue.message),
            ['must be at least 32 characters'],
        );
        assert.throws(() => readVariable('READ_ACCESS', { READ_ACCESS: 'open' }), { name: 'ZodError' });
        assert.throws(() => readVariable('DISCORD_CLIENT_ID', { DISCORD_CLIENT_ID: 'app' }), { name: 'ZodError' });
    });

    test('parses and trims set values', () => {
        const env = {
            NODE_ENV: 'production',
            MONGO_URI: ' mongodb+srv://user:pass@cluster/sekai ',
            BOT_TOKEN: ' token ',
            GUILD_ID: '100000000000000001',
            PORT: '2019',
            HOST: '::1',
            FRONTEND_URL: 'https://sekai.azaken.com',
            RATE_LIMIT_WRITES: '5',
            BACKUP_DIR: ' /backups ',
        };
        assert.equal(readVariable('NODE_ENV', env), 'production');
        assert.equal(readVariable('MONGO_URI', env), 'mongodb+srv://user:pass@cluster/sekai');
        assert.equal(readVariable('BOT_TOKEN', env), 'token');
        assert.equal(readVariable('GUILD_ID', env), '100000000000000001');
        assert.equal(readVariable('PORT', env), 2019);
        assert.equal(readVariable('HOST', env), '::1');
        assert.equal(readVariable('FRONTEND_URL', env), 'https://sekai.azaken.com');
        assert.equal(
            readVariable('FRONTEND_URL', { FRONTEND_URL: ' http://localhost:5173 ' }),
            'http://localhost:5173',
        );
        assert.equal(readVariable('RATE_LIMIT_WRITES', env), 5);
        assert.equal(readVariable('BACKUP_DIR', env), '/backups');
    });

    test('reads the process environment by default', () => {
        assert.equal(typeof readVariable('NODE_ENV'), 'string');
    });

    test('refuses malformed values', () => {
        const bad = {
            NODE_ENV: 'staging',
            MONGO_URI: 'postgres://db',
            GUILD_ID: 'guild',
            PORT: '70000',
            HOST: 'example.com',
            FRONTEND_URL: 'ftp://sekai',
            RATE_LIMIT_READS: '0',
        };
        for (const name of Object.keys(bad)) assert.throws(() => readVariable(name, bad), { name: 'ZodError' }, name);
        assert.throws(() => readVariable('FRONTEND_URL', { FRONTEND_URL: 'not a url' }), { name: 'ZodError' });
        assert.throws(() => readVariable('MONGO_URI', { MONGO_URI: 'mongodb://' }), { name: 'ZodError' });
    });

    test('keeps the message of the reader it wraps', () => {
        const parsed = VARIABLES.PORT.safeParse('0');
        assert.deepEqual(
            parsed.error.issues.map((issue) => [issue.code, issue.message]),
            [['custom', 'PORT must be a whole number from 1 to 65535, got "0"']],
        );
    });
});

describe('requiredVariable', () => {
    test('returns a set value and names a missing one', () => {
        assert.equal(requiredVariable('BOT_TOKEN', { BOT_TOKEN: 't' }), 't');
        assert.throws(() => requiredVariable('MONGO_URI', { MONGO_URI: ' ' }), {
            name: 'RangeError',
            message: 'MONGO_URI must be set',
        });
        assert.throws(() => requiredVariable('BACKUP_DIR'), /BACKUP_DIR must be set/);
    });
});

describe('helpers', () => {
    test('rawValue drops blank values only', () => {
        assert.equal(rawValue({ A: ' x ' }, 'A'), ' x ');
        assert.equal(rawValue({ A: '   ' }, 'A'), undefined);
        assert.equal(rawValue({}, 'A'), undefined);
    });

    test('splitList trims and drops empty entries', () => {
        assert.deepEqual(splitList(' 1, 2 ,,3 '), ['1', '2', '3']);
        assert.deepEqual(splitList(''), []);
    });

    test('snowflake explains a missing and a malformed id', () => {
        assert.equal(snowflake.parse(' 100000000000000001 '), '100000000000000001');
        assert.deepEqual(
            snowflake.safeParse(undefined).error.issues.map((issue) => issue.message),
            ['must be set'],
        );
        assert.deepEqual(
            snowflake.safeParse(5).error.issues.map((issue) => issue.message),
            ['Invalid input: expected string, received number'],
        );
        assert.deepEqual(
            snowflake.safeParse('123').error.issues.map((issue) => issue.message),
            ['must be a Discord id (17 to 20 digits)'],
        );
    });

    test('names the variables that replaced the old ones', () => {
        assert.deepEqual(RENAMED, {
            DISCORD_TOKEN: 'BOT_TOKEN',
            DISCORD_GUILD_ID: 'GUILD_ID',
            SERVER_GUILD_ID: 'GUILD_ID',
        });
    });
});
