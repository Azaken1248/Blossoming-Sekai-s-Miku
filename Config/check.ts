import { readGuildSettings } from './guildSettings.ts';
import { RENAMED, rawValue, VARIABLES, type VariableName } from './variables.ts';

export type ProcessKind = 'bot' | 'api' | 'backup';

interface Needs {
    readonly required: readonly VariableName[];
    readonly optional: readonly VariableName[];
    readonly guild: boolean;
}

export const NEEDS: Readonly<Record<ProcessKind, Needs>> = {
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

const productionProblems = (kind: ProcessKind, env: NodeJS.ProcessEnv): string[] =>
    kind === 'api' && rawValue(env, 'NODE_ENV') === 'production' && rawValue(env, 'API_KEY') === undefined
        ? ['API_KEY: must be set when NODE_ENV is production']
        : [];

export const findConfigProblems = (kind: ProcessKind, env: NodeJS.ProcessEnv = process.env): string[] => {
    const { required, optional, guild } = NEEDS[kind];
    return [
        ...renamedProblems(env),
        ...variableProblems(required, true, env),
        ...variableProblems(optional, false, env),
        ...productionProblems(kind, env),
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
