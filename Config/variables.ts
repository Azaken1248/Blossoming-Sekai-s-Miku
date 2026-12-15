import { z } from 'zod';
import {
    DEFAULT_BOT_HEALTH_PORT,
    DEFAULT_READS,
    DEFAULT_WRITES,
    readHost,
    readLimit,
    readPort,
    readSessionDays,
    readWorkers,
} from './parsers.ts';
import { READ_MODES } from '../Utils/domain/access.ts';
import { isSnowflake } from '../Utils/domain/ids.ts';

export const MUST_BE_SET = 'must be set';

export const MIN_SESSION_SECRET = 32;

export const snowflake = z
    .string({ error: (issue) => (issue.input === undefined ? MUST_BE_SET : undefined) })
    .trim()
    .refine(isSnowflake, { error: 'must be a Discord id (17 to 20 digits)' });

export const splitList = (raw: string): string[] =>
    raw
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean);

const parsedBy = <T>(read: (raw: string | undefined) => T) =>
    z
        .string()
        .optional()
        .transform((raw, context) => {
            try {
                return read(raw);
            } catch (error) {
                context.addIssue({ code: 'custom', message: (error as Error).message });
                return z.NEVER;
            }
        });

const text = z.string().trim().optional();

const mongoUri = z
    .string()
    .trim()
    .regex(/^mongodb(\+srv)?:\/\/\S+$/, { error: 'must be a mongodb:// or mongodb+srv:// address' })
    .optional();

export const readIdList = (raw: string | undefined): readonly string[] => {
    const ids = raw === undefined ? [] : splitList(raw);
    if (!ids.every(isSnowflake)) throw new RangeError('must be Discord ids (17 to 20 digits) separated by commas');
    return ids;
};

const httpUrl = z
    .string()
    .trim()
    .refine(
        (raw) => {
            const protocol = URL.parse(raw)?.protocol;
            return protocol === 'http:' || protocol === 'https:';
        },
        { error: 'must be an http or https address' },
    )
    .optional();

export const VARIABLES = {
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    MONGO_URI: mongoUri,
    BOT_TOKEN: text,
    GUILD_ID: snowflake.optional(),
    READ_ACCESS: z.enum(READ_MODES).default('public'),
    SESSION_DAYS: parsedBy(readSessionDays),
    SESSION_SECRET: z
        .string()
        .trim()
        .min(MIN_SESSION_SECRET, { error: `must be at least ${String(MIN_SESSION_SECRET)} characters` })
        .optional(),
    DISCORD_CLIENT_ID: snowflake.optional(),
    DISCORD_CLIENT_SECRET: text,
    API_PUBLIC_URL: httpUrl,
    PORT: parsedBy((raw) => readPort(raw)),
    HOST: parsedBy(readHost),
    SHARE_PORT: z
        .enum(['true', 'false'])
        .default('false')
        .transform((value) => value === 'true'),
    READY_FILE: text,
    CORS_ORIGINS: z.string().optional(),
    FRONTEND_URL: httpUrl,
    RATE_LIMIT_READS: parsedBy((raw) => readLimit(raw, DEFAULT_READS, 'RATE_LIMIT_READS')),
    RATE_LIMIT_WRITES: parsedBy((raw) => readLimit(raw, DEFAULT_WRITES, 'RATE_LIMIT_WRITES')),
    API_WORKERS: parsedBy(readWorkers),
    REDIS_URL: z
        .string()
        .trim()
        .refine(
            (raw) => {
                const protocol = URL.parse(raw)?.protocol;
                return protocol === 'redis:' || protocol === 'rediss:';
            },
            { error: 'must be a redis:// or rediss:// address' },
        )
        .optional(),
    BACKUP_DIR: text,
    BACKUP_COPY_DIR: text,
    MIRROR_URI: mongoUri,
    MIGRATE_MONGO_URI: mongoUri,
    DEV_USER_IDS: parsedBy(readIdList),
    LOG_LEVEL: z
        .string()
        .trim()
        .pipe(z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']))
        .optional()
        .transform((level) => level ?? 'info'),
    SENTRY_DSN: httpUrl,
    BOT_HEALTH_PORT: parsedBy((raw) => readPort(raw, 'BOT_HEALTH_PORT', DEFAULT_BOT_HEALTH_PORT, 0)),
} as const;

export type VariableName = keyof typeof VARIABLES;
export type VariableValue<Name extends VariableName> = z.output<(typeof VARIABLES)[Name]>;

export const RENAMED: Readonly<Record<string, VariableName>> = {
    DISCORD_TOKEN: 'BOT_TOKEN',
    DISCORD_GUILD_ID: 'GUILD_ID',
    SERVER_GUILD_ID: 'GUILD_ID',
};

export const rawValue = (env: NodeJS.ProcessEnv, name: string): string | undefined => {
    const raw = env[name];
    return raw === undefined || raw.trim() === '' ? undefined : raw;
};

export const readVariable = <Name extends VariableName>(
    name: Name,
    env: NodeJS.ProcessEnv = process.env,
): VariableValue<Name> => VARIABLES[name].parse(rawValue(env, name)) as VariableValue<Name>;

export const requiredVariable = <Name extends VariableName>(
    name: Name,
    env: NodeJS.ProcessEnv = process.env,
): NonNullable<VariableValue<Name>> => {
    const value = readVariable(name, env);
    if (value === undefined) throw new RangeError(`${name} must be set`);
    return value;
};
