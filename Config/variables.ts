import { z } from 'zod';
import { DEFAULT_READS, DEFAULT_WRITES, readCardServiceUrl, readHost, readLimit, readPort } from './parsers.ts';
import { isSnowflake } from '../Utils/domain/ids.ts';

export const MUST_BE_SET = 'must be set';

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
    MONGO_URI: z
        .string()
        .trim()
        .regex(/^mongodb(\+srv)?:\/\/\S+$/, { error: 'must be a mongodb:// or mongodb+srv:// address' })
        .optional(),
    BOT_TOKEN: text,
    GUILD_ID: snowflake.optional(),
    API_KEY: text,
    PORT: parsedBy(readPort),
    HOST: parsedBy(readHost),
    CORS_ORIGINS: z.string().optional(),
    FRONTEND_URL: httpUrl,
    RATE_LIMIT_READS: parsedBy((raw) => readLimit(raw, DEFAULT_READS, 'RATE_LIMIT_READS')),
    RATE_LIMIT_WRITES: parsedBy((raw) => readLimit(raw, DEFAULT_WRITES, 'RATE_LIMIT_WRITES')),
    CARD_SERVICE_URL: parsedBy(readCardServiceUrl),
    BACKUP_DIR: text,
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
