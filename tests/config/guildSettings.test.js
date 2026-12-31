import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    accessOf,
    crewRoleIdsOf,
    envGuildSettings,
    guildSettings,
    guildSettingsSchema,
    GuildSettingsError,
    readGuildSettings,
    roleNamesOf,
    roleVariable,
    rulesOf,
} from '../../Config/guildSettings.ts';
import { REMINDER_THRESHOLDS, ROLE_TABLE, SCHEDULER_INTERVAL_MINUTES } from '../../Config/roleTable.ts';
import { DAY, WEEK } from '../../Utils/domain/durations.ts';
import { GUILD_ENV } from './settings.js';

const without = (...names) => Object.fromEntries(Object.entries(GUILD_ENV).filter(([name]) => !names.includes(name)));

describe('role table', () => {
    test('lists every role once, in the order the slash command offers them', () => {
        assert.deepEqual(
            ROLE_TABLE.map((role) => role.key),
            [
                'va',
                'sva',
                'translyricist',
                'lyricist',
                'composer',
                'editor',
                'mixer',
                'artist',
                'skit_writer',
                'bot_dev',
            ],
        );
    });

    test('every work role is a crew role, so three strikes mean the same for everyone', () => {
        assert.deepEqual(
            ROLE_TABLE.filter((role) => !role.crew).map((role) => role.key),
            [],
        );
    });

    test('keeps the task types, deadlines and extensions for each role', () => {
        assert.deepEqual(Object.fromEntries(ROLE_TABLE.map(({ key, ...rule }) => [key, rule])), {
            va: {
                name: 'VA',
                crew: true,
                tasks: { skit: 2 * WEEK, story: 3 * WEEK, joke_cover: 3 * WEEK },
                extension: WEEK,
            },
            sva: {
                name: 'SVA',
                crew: true,
                tasks: { short_cover: 3 * WEEK, full_cover: 4 * WEEK, joke_cover: 3 * WEEK },
                extension: 2 * WEEK,
            },
            translyricist: {
                name: 'translyricist',
                crew: true,
                tasks: { short_cover: 2 * WEEK, full_cover: 3 * WEEK },
                extension: 2 * WEEK,
            },
            lyricist: {
                name: 'lyricist',
                crew: true,
                tasks: { short_song: 4 * WEEK, long_song: 5 * WEEK },
                extension: 2 * WEEK,
            },
            composer: {
                name: 'composer',
                crew: true,
                tasks: { short_song: 5 * WEEK, long_song: 7 * WEEK },
                extension: 3 * WEEK,
            },
            editor: {
                name: 'editor',
                crew: true,
                tasks: { skit: 2 * WEEK, story: 3 * WEEK, color_mv: 3 * WEEK, '2d_mv': 5 * WEEK },
                extension: 2 * WEEK,
                taskExtensions: { skit: WEEK, story: WEEK },
            },
            mixer: {
                name: 'mixer',
                crew: true,
                tasks: { short_cover: 3 * WEEK, full_cover: 4 * WEEK },
                extension: 2 * WEEK,
            },
            artist: { name: 'artist', crew: true, tasks: { custom_task: WEEK }, extension: 2 * WEEK },
            skit_writer: { name: 'skit_writer', crew: true, tasks: { custom_task: WEEK }, extension: WEEK },
            bot_dev: {
                name: 'BOT DEV',
                crew: true,
                tasks: { bot_feature: 7 * DAY, bug_fix: 3 * DAY },
                extension: 3 * DAY,
            },
        });
        assert.equal(WEEK, 7 * DAY);
    });

    test('keeps the reminder thresholds and the scheduler interval', () => {
        assert.deepEqual(REMINDER_THRESHOLDS, {
            SHORT_TASK: { duration: 7 * DAY, firstReminder: 2 * DAY, finalReminder: DAY },
            MEDIUM_TASK: { duration: 21 * DAY, firstReminder: 5 * DAY, finalReminder: DAY },
            LONG_TASK: { firstReminder: 7 * DAY, finalReminder: DAY },
        });
        assert.equal(SCHEDULER_INTERVAL_MINUTES, 60);
    });
});

describe('readGuildSettings', () => {
    test('builds the settings, keeping only the roles that have an id', () => {
        const { settings, problems } = readGuildSettings(GUILD_ENV);
        assert.deepEqual(problems, []);
        assert.deepEqual(settings.channels, {
            log: '100000000000000101',
            reminder: '100000000000000102',
            approval: '100000000000000103',
        });
        assert.equal(settings.ownerRoleId, '100000000000000201');
        assert.deepEqual(settings.managerRoleIds, ['100000000000000202', '100000000000000203']);
        assert.deepEqual(settings.adminUserIds, ['100000000000000301']);
        assert.deepEqual(
            settings.roles.map((role) => [role.key, role.id]),
            [
                ['va', '100000000000000401'],
                ['editor', '100000000000000402'],
                ['bot_dev', '100000000000000403'],
            ],
        );
    });

    test('allows empty manager and admin lists when they are set', () => {
        const { settings } = readGuildSettings({ ...GUILD_ENV, MANAGER_ROLE_IDS: ' ', ADMIN_USER_IDS: ',' });
        assert.deepEqual([settings.managerRoleIds, settings.adminUserIds], [[], []]);
    });

    test('names every missing variable', () => {
        const { settings, problems } = readGuildSettings({});
        assert.equal(settings, null);
        assert.deepEqual(problems, [
            'LOG_CHANNEL_ID: must be set',
            'REMINDER_CHANNEL_ID: must be set',
            'APPROVAL_CHANNEL_ID: must be set',
            'OWNER_ROLE_ID: must be set',
            'MANAGER_ROLE_IDS: must be set',
            'ADMIN_USER_IDS: must be set',
            'ROLE_ID_*: needs at least one role',
        ]);
    });

    test('names every malformed id, by variable and list entry', () => {
        const { problems } = readGuildSettings({
            ...GUILD_ENV,
            LOG_CHANNEL_ID: 'log',
            OWNER_ROLE_ID: '12',
            MANAGER_ROLE_IDS: '100000000000000202,manager',
            ADMIN_USER_IDS: 'admin',
            ROLE_ID_EDITOR: 'editor',
        });
        assert.deepEqual(problems, [
            'LOG_CHANNEL_ID: must be a Discord id (17 to 20 digits)',
            'OWNER_ROLE_ID: must be a Discord id (17 to 20 digits)',
            'MANAGER_ROLE_IDS entry 2: must be a Discord id (17 to 20 digits)',
            'ADMIN_USER_IDS entry 1: must be a Discord id (17 to 20 digits)',
            'ROLE_ID_EDITOR: must be a Discord id (17 to 20 digits)',
        ]);
    });

    test('refuses two roles with the same id', () => {
        const { settings, problems } = readGuildSettings({ ...GUILD_ENV, ROLE_ID_BOT_DEV: GUILD_ENV.ROLE_ID_VA });
        assert.equal(settings, null);
        assert.deepEqual(problems, ['ROLE_ID_BOT_DEV: is the same as ROLE_ID_VA']);
    });

    test('refuses a role variable that matches no role', () => {
        const { settings, problems } = readGuildSettings({
            ...GUILD_ENV,
            ROLE_ID_VAS: '100000000000000499',
            ROLE_ID_ARTISTS: '100000000000000498',
        });
        assert.equal(settings, null);
        const known = ROLE_TABLE.map((role) => roleVariable(role.key)).join(', ');
        assert.deepEqual(problems, [
            `ROLE_ID_ARTISTS: is not a known role (known: ${known})`,
            `ROLE_ID_VAS: is not a known role (known: ${known})`,
        ]);
    });

    test('works without any one optional role', () => {
        assert.deepEqual(readGuildSettings(without('ROLE_ID_EDITOR')).problems, []);
    });
});

describe('guildSettingsSchema', () => {
    const settings = readGuildSettings(GUILD_ENV).settings;

    test('accepts what the env source builds', () => {
        assert.deepEqual(guildSettingsSchema.parse(settings), settings);
    });

    test('refuses bad keys, blank names, bad tasks and bad durations', () => {
        const [va] = settings.roles;
        const parsed = guildSettingsSchema.safeParse({
            ...settings,
            roles: [
                va,
                { ...va, key: 'Bad Key', id: '100000000000000499', name: ' ', tasks: {} },
                {
                    ...va,
                    key: 'x',
                    id: '100000000000000498',
                    name: 'x',
                    tasks: { 'Bad Type': WEEK, 'skit!': WEEK },
                    extension: -1,
                },
            ],
        });
        assert.deepEqual(
            parsed.error.issues.map((issue) => [issue.path.join('.'), issue.message]),
            [
                ['roles.1.key', 'Invalid string: must match pattern /^[a-z][a-z0-9_]*$/'],
                ['roles.1.name', 'Too small: expected string to have >=1 characters'],
                ['roles.1.tasks', 'needs at least one task'],
                ['roles.2.tasks.Bad Type', 'Invalid key in record'],
                ['roles.2.tasks.skit!', 'Invalid key in record'],
                ['roles.2.extension', 'Too small: expected number to be >0'],
            ],
        );
    });

    test('refuses a role with no extension length, and lengths for tasks it does not have', () => {
        const [{ extension: _extension, ...va }] = settings.roles;
        const problemsWith = (changes) =>
            guildSettingsSchema
                .safeParse({ ...settings, roles: [{ ...va, ...changes }] })
                .error?.issues.map((issue) => [issue.path.join('.'), issue.message]);
        assert.deepEqual(problemsWith({}), [
            ['roles.0.extension', 'Invalid input: expected number, received undefined'],
        ]);
        assert.equal(problemsWith({ extension: WEEK, taskExtensions: { skit: DAY } }), undefined);
        assert.deepEqual(problemsWith({ extension: WEEK, taskExtensions: { skit: 0 } }), [
            ['roles.0.taskExtensions.skit', 'Too small: expected number to be >0'],
        ]);
        assert.deepEqual(problemsWith({ extension: WEEK, taskExtensions: { skit: DAY, color_mv: DAY } }), [
            ['roles.0.taskExtensions.color_mv', 'is not a task type of this role'],
        ]);
    });

    test('reports repeated keys and names against the first role that used them', () => {
        const [va, editor] = settings.roles;
        const parsed = guildSettingsSchema.safeParse({
            ...settings,
            roles: [va, { ...editor, key: 'va', name: 'VA' }],
        });
        assert.deepEqual(
            parsed.error.issues.map((issue) => [issue.code, issue.path.join('.'), issue.message]),
            [
                ['custom', 'roles.1.key', 'repeats the key of roles[0]'],
                ['custom', 'roles.1.name', 'repeats the name of roles[0]'],
            ],
        );
    });
});

describe('envGuildSettings', () => {
    test('reads the environment once and keeps the result', () => {
        const env = { ...GUILD_ENV };
        const source = envGuildSettings(env);
        const first = source.current();
        env.LOG_CHANNEL_ID = '100000000000000999';
        assert.equal(source.current(), first);
        assert.equal(first.channels.log, '100000000000000101');
    });

    test('throws every problem at once', () => {
        assert.throws(
            () => envGuildSettings({ ...GUILD_ENV, OWNER_ROLE_ID: '', ROLE_ID_VA: 'x' }).current(),
            (error) => {
                assert.ok(error instanceof GuildSettingsError);
                assert.equal(error.name, 'GuildSettingsError');
                assert.deepEqual(error.problems, [
                    'OWNER_ROLE_ID: must be set',
                    'ROLE_ID_VA: must be a Discord id (17 to 20 digits)',
                ]);
                assert.equal(
                    error.message,
                    'Guild settings are invalid:\n  - OWNER_ROLE_ID: must be set\n  - ROLE_ID_VA: must be a Discord id (17 to 20 digits)',
                );
                return true;
            },
        );
    });

    test('the shared source reads the process environment', () => {
        for (const [name, value] of Object.entries(GUILD_ENV)) process.env[name] ??= value;
        assert.equal(guildSettings.current(), guildSettings.current());
        assert.ok(guildSettings.current().roles.length > 0);
    });
});

describe('views', () => {
    const settings = readGuildSettings(GUILD_ENV).settings;

    test('rules are keyed by role id, without the key, id or crew flag', () => {
        const rules = rulesOf(settings);
        assert.deepEqual(Object.keys(rules), ['100000000000000401', '100000000000000402', '100000000000000403']);
        assert.deepEqual(rules['100000000000000403'], {
            name: 'BOT DEV',
            tasks: { bot_feature: 7 * DAY, bug_fix: 3 * DAY },
            extension: 3 * DAY,
        });
        assert.deepEqual(Object.keys(rules['100000000000000402']), ['name', 'tasks', 'extension', 'taskExtensions']);
    });

    test('crew roles, access and role names', () => {
        assert.deepEqual(crewRoleIdsOf(settings), ['100000000000000401', '100000000000000402', '100000000000000403']);
        assert.deepEqual(accessOf(settings), {
            OWNER_ROLE_ID: '100000000000000201',
            MANAGER_ROLE_IDS: ['100000000000000202', '100000000000000203'],
            ADMIN_USER_IDS: ['100000000000000301'],
        });
        const named = readGuildSettings({ ...GUILD_ENV, ROLE_ID_SKIT_WRITER: '100000000000000404' }).settings;
        assert.deepEqual(Object.fromEntries(roleNamesOf(named)), {
            '100000000000000401': 'VA',
            '100000000000000402': 'editor',
            '100000000000000404': 'skit writer',
            '100000000000000403': 'BOT DEV',
        });
    });

    test('each view is built once per settings object', () => {
        assert.equal(rulesOf(settings), rulesOf(settings));
        assert.equal(crewRoleIdsOf(settings), crewRoleIdsOf(settings));
        assert.notEqual(rulesOf(settings), rulesOf(readGuildSettings(GUILD_ENV).settings));
    });
});
