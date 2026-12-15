import { readGuildSettings } from './guildSettings.ts';
import { RENAMED, rawValue, VARIABLES, type VariableName } from './variables.ts';

export type ProcessKind = 'bot' | 'api' | 'backup' | 'keys' | 'migrate';

interface Needs {
    readonly required: readonly VariableName[];
    readonly optional: readonly VariableName[];
    readonly guild: boolean;
}

export const NEEDS: Readonly<Record<ProcessKind, Needs>> = {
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
            'SHARE_PORT',
            'READY_FILE',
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
        optional: ['NODE_ENV', 'LOG_LEVEL', 'SENTRY_DSN', 'BACKUP_COPY_DIR', 'MIRROR_URI', 'DEV_USER_IDS', 'BOT_TOKEN'],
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
};

const renamedProblems = (env: NodeJS.ProcessEnv): string[] =>
    Object.entries(RENAMED)
        .filter(([old]) => env[old] !== undefined)
        .map(([old, current]) => `${old}: is no longer read; use ${current}`);

const variableProblems = (names: readonly VariableName[], required: boolean, env: NodeJS.ProcessEnv): string[] =>
    names.flatMap((name) => {
        const raw = rawValue(env, name);
        if (raw === undefined) return required ? [`${name}: must be set`] : [];
        const parsed = VARIABLES[name].safeParse(raw);
        return parsed.success ? [] : parsed.error.issues.map((issue) => `${name}: ${issue.message}`);
    });

export const LOGIN_VARIABLES: readonly VariableName[] = [
    'DISCORD_CLIENT_ID',
    'DISCORD_CLIENT_SECRET',
    'SESSION_SECRET',
    'API_PUBLIC_URL',
];

const GATED_VARIABLES: readonly VariableName[] = [...LOGIN_VARIABLES, 'BOT_TOKEN', 'GUILD_ID'];

const missing = (names: readonly VariableName[], env: NodeJS.ProcessEnv) =>
    names.filter((name) => rawValue(env, name) === undefined);

const loginProblems = (kind: ProcessKind, env: NodeJS.ProcessEnv): string[] => {
    if (kind !== 'api') return [];
    if (rawValue(env, 'READ_ACCESS') === 'gated') {
        return missing(GATED_VARIABLES, env).map((name) => `${name}: must be set when READ_ACCESS is gated`);
    }
    const unset = missing(LOGIN_VARIABLES, env);
    if (unset.length === LOGIN_VARIABLES.length) return [];
    return unset.map((name) => `${name}: must be set with the other login settings (${LOGIN_VARIABLES.join(', ')})`);
};

const severalWorkers = (env: NodeJS.ProcessEnv): boolean => {
    const workers = VARIABLES.API_WORKERS.safeParse(rawValue(env, 'API_WORKERS'));
    return workers.success && workers.data > 1;
};

const workerProblems = (kind: ProcessKind, env: NodeJS.ProcessEnv): string[] =>
    kind === 'api' && severalWorkers(env) && rawValue(env, 'REDIS_URL') === undefined
        ? ['REDIS_URL: must be set when API_WORKERS is above 1, so the workers share one rate limit']
        : [];

const sameAddress = (env: NodeJS.ProcessEnv, a: VariableName, b: VariableName): boolean => {
    const first = rawValue(env, a);
    return first !== undefined && first.trim() === rawValue(env, b)?.trim();
};

const backupProblems = (kind: ProcessKind, env: NodeJS.ProcessEnv): string[] => {
    if (kind !== 'backup') return [];
    return [
        ...(sameAddress(env, 'MIRROR_URI', 'MONGO_URI') ? ['MIRROR_URI: must not be the same as MONGO_URI'] : []),
        ...(rawValue(env, 'DEV_USER_IDS') !== undefined && rawValue(env, 'BOT_TOKEN') === undefined
            ? ['BOT_TOKEN: must be set when DEV_USER_IDS is set, so failures can be sent']
            : []),
    ];
};

const databaseOf = (uri: string | undefined): string | undefined => {
    const match = /^mongodb(?:\+srv)?:\/\/[^/?]*\/?([^?]*)/.exec(uri?.trim() ?? '');
    return match ? match[1] || 'test' : undefined;
};

const migrateProblems = (kind: ProcessKind, env: NodeJS.ProcessEnv): string[] => {
    if (kind !== 'migrate') return [];
    const target = databaseOf(rawValue(env, 'MIGRATE_MONGO_URI'));
    const live = databaseOf(rawValue(env, 'MONGO_URI'));
    return target === undefined || live === undefined || target === live
        ? []
        : ['MIGRATE_MONGO_URI: must name the same database as MONGO_URI'];
};

export const RETIRED: Readonly<Record<string, { readonly by: ProcessKind; readonly note: string }>> = {
    API_KEY: {
        by: 'api',
        note: 'is no longer read; API keys are stored in the database, create one with npm run keys -- create',
    },
    CARD_SERVICE_URL: { by: 'bot', note: 'is no longer read; Miku draws /card itself' },
};

export const findConfigWarnings = (kind: ProcessKind, env: NodeJS.ProcessEnv = process.env): string[] =>
    Object.entries(RETIRED)
        .filter(([name, { by }]) => by === kind && rawValue(env, name) !== undefined)
        .map(([name, { note }]) => `${name}: ${note}`);

export const findConfigProblems = (kind: ProcessKind, env: NodeJS.ProcessEnv = process.env): string[] => {
    const { required, optional, guild } = NEEDS[kind];
    return [
        ...renamedProblems(env),
        ...variableProblems(required, true, env),
        ...variableProblems(optional, false, env),
        ...loginProblems(kind, env),
        ...workerProblems(kind, env),
        ...backupProblems(kind, env),
        ...migrateProblems(kind, env),
        ...(guild ? readGuildSettings(env).problems : []),
    ];
};

export class ConfigInvalidError extends Error {
    readonly problems: readonly string[];

    constructor(kind: ProcessKind, problems: readonly string[]) {
        super(
            `Config for the ${kind} is invalid (secrets are never shown):\n${problems.map((problem) => `  - ${problem}`).join('\n')}`,
        );
        this.name = 'ConfigInvalidError';
        this.problems = problems;
    }
}

export const requireValidConfig = (kind: ProcessKind, env: NodeJS.ProcessEnv = process.env): void => {
    const problems = findConfigProblems(kind, env);
    if (problems.length > 0) throw new ConfigInvalidError(kind, problems);
};
