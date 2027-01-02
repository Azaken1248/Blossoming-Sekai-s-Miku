import { z } from 'zod';
import type { Limits, RoleRule, RoleRules } from '../Utils/domain/model.ts';
import type { AccessConfig } from '../Utils/permissions.ts';
import { LIMITS, REMINDER_THRESHOLDS, ROLE_TABLE } from './roleTable.ts';
import { MUST_BE_SET, rawValue, snowflake, splitList } from './variables.ts';

const duration = z.number().int().positive();

export type RoleSetting = z.output<typeof roleSchema>;

const lengths = z.record(z.string().regex(/^[a-z0-9_]+$/), duration);

const roleSchema = z
    .object({
        key: z.string().regex(/^[a-z][a-z0-9_]*$/),
        id: snowflake,
        name: z.string().trim().min(1),
        crew: z.boolean(),
        tasks: lengths.refine((tasks) => Object.keys(tasks).length > 0, { error: 'needs at least one task' }),
        extension: duration,
        taskExtensions: lengths.optional(),
    })
    .superRefine(({ tasks, taskExtensions = {} }, context) => {
        for (const taskType of Object.keys(taskExtensions)) {
            if (!Object.hasOwn(tasks, taskType)) {
                context.addIssue({
                    code: 'custom',
                    path: ['taskExtensions', taskType],
                    message: 'is not a task type of this role',
                });
            }
        }
    });

const MOST_STRIKES_STORED = 3;
const MOST_EXTENSIONS_STORED = 2;

const limitsSchema = z.object({
    strikes: z.number().int().min(1).max(MOST_STRIKES_STORED),
    extensionsPerTask: z.number().int().min(1).max(MOST_EXTENSIONS_STORED),
    requestLifetimeMs: duration,
    timeAfterReviewMs: duration,
    similarDeadlineMs: duration,
    lateReminderMs: duration,
    timeAfterLateReminderMs: duration,
});

const reminderPair = { firstReminder: duration, finalReminder: duration };
const finalIsLast = (pair: { readonly firstReminder: number; readonly finalReminder: number }) =>
    pair.finalReminder < pair.firstReminder;
const FINAL_IS_LAST = { error: 'needs its final reminder after the first' };
const bandSchema = z.object({ duration, ...reminderPair }).refine(finalIsLast, FINAL_IS_LAST);

const remindersSchema = z.object({
    SHORT_TASK: bandSchema,
    MEDIUM_TASK: bandSchema,
    LONG_TASK: z.object(reminderPair).refine(finalIsLast, FINAL_IS_LAST),
});

const flagDuplicates = (roles: readonly RoleSetting[], field: 'id' | 'key' | 'name', context: z.RefinementCtx) => {
    const seen = new Map<string, number>();
    roles.forEach((role, index) => {
        const first = seen.get(role[field]);
        if (first === undefined) seen.set(role[field], index);
        else
            context.addIssue({
                code: 'custom',
                path: ['roles', index, field],
                message: `repeats the ${field} of roles[${String(first)}]`,
                params: { sameAs: first },
            });
    });
};

export const guildSettingsSchema = z
    .object({
        channels: z.object({ log: snowflake, reminder: snowflake, approval: snowflake }),
        ownerRoleId: snowflake,
        managerRoleIds: z.array(snowflake, { error: MUST_BE_SET }),
        adminUserIds: z.array(snowflake, { error: MUST_BE_SET }),
        roles: z.array(roleSchema).min(1, { error: 'needs at least one role' }),
        limits: limitsSchema,
        reminders: remindersSchema,
    })
    .superRefine((settings, context) => {
        for (const field of ['id', 'key', 'name'] as const) flagDuplicates(settings.roles, field, context);
    });

export type GuildSettings = z.output<typeof guildSettingsSchema>;

export interface GuildSettingsSource {
    current(): GuildSettings;
}

export const roleVariable = (key: string): string => `ROLE_ID_${key.toUpperCase()}`;

const ROLE_PREFIX = 'ROLE_ID_';
const KNOWN_ROLE_VARIABLES = new Set(ROLE_TABLE.map((role) => roleVariable(role.key)));

const listOf = (raw: string | undefined) => (raw === undefined ? undefined : splitList(raw));

const fromEnv = (env: NodeJS.ProcessEnv) => ({
    channels: {
        log: rawValue(env, 'LOG_CHANNEL_ID'),
        reminder: rawValue(env, 'REMINDER_CHANNEL_ID'),
        approval: rawValue(env, 'APPROVAL_CHANNEL_ID'),
    },
    ownerRoleId: rawValue(env, 'OWNER_ROLE_ID'),
    managerRoleIds: listOf(env['MANAGER_ROLE_IDS']),
    adminUserIds: listOf(env['ADMIN_USER_IDS']),
    roles: ROLE_TABLE.flatMap((role) => {
        const id = rawValue(env, roleVariable(role.key));
        return id === undefined ? [] : [{ ...role, id }];
    }),
    limits: LIMITS,
    reminders: REMINDER_THRESHOLDS,
});

const FIXED_NAMES: Readonly<Record<string, string>> = {
    'channels.log': 'LOG_CHANNEL_ID',
    'channels.reminder': 'REMINDER_CHANNEL_ID',
    'channels.approval': 'APPROVAL_CHANNEL_ID',
    ownerRoleId: 'OWNER_ROLE_ID',
    managerRoleIds: 'MANAGER_ROLE_IDS',
    adminUserIds: 'ADMIN_USER_IDS',
};

type Keyed = readonly { readonly key: string }[];

const roleAt = (roles: Keyed, index: number) => roleVariable((roles[index] as { readonly key: string }).key);

const variableFor = ([first, second]: readonly PropertyKey[], roles: Keyed): string => {
    if (first === 'roles') return typeof second === 'number' ? roleAt(roles, second) : `${ROLE_PREFIX}*`;
    const name = FIXED_NAMES[first === 'channels' ? `channels.${String(second)}` : String(first)] as string;
    return typeof second === 'number' ? `${name} entry ${String(second + 1)}` : name;
};

const describeIssue = (issue: z.core.$ZodIssue, roles: Keyed): string => {
    const sameAs = (issue as { readonly params?: { readonly sameAs?: number } }).params?.sameAs;
    const message = sameAs === undefined ? issue.message : `is the same as ${roleAt(roles, sameAs)}`;
    return `${variableFor(issue.path, roles)}: ${message}`;
};

const unknownRoleVariables = (env: NodeJS.ProcessEnv): string[] =>
    Object.keys(env)
        .filter((name) => name.startsWith(ROLE_PREFIX) && !KNOWN_ROLE_VARIABLES.has(name))
        .sort()
        .map((name) => `${name}: is not a known role (known: ${[...KNOWN_ROLE_VARIABLES].join(', ')})`);

export interface GuildSettingsReading {
    readonly settings: GuildSettings | null;
    readonly problems: readonly string[];
}

export const readGuildSettings = (env: NodeJS.ProcessEnv): GuildSettingsReading => {
    const candidate = fromEnv(env);
    const parsed = guildSettingsSchema.safeParse(candidate);
    const problems = [
        ...unknownRoleVariables(env),
        ...(parsed.success ? [] : parsed.error.issues.map((issue) => describeIssue(issue, candidate.roles))),
    ];
    return { settings: parsed.success && problems.length === 0 ? parsed.data : null, problems };
};

export class GuildSettingsError extends Error {
    readonly problems: readonly string[];

    constructor(problems: readonly string[]) {
        super(`Guild settings are invalid:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
        this.name = 'GuildSettingsError';
        this.problems = problems;
    }
}

export const envGuildSettings = (env: NodeJS.ProcessEnv = process.env): GuildSettingsSource => {
    let cached: GuildSettings | undefined;
    return {
        current() {
            if (cached === undefined) {
                const { settings, problems } = readGuildSettings(env);
                if (settings === null) throw new GuildSettingsError(problems);
                cached = settings;
            }
            return cached;
        },
    };
};

export const guildSettings: GuildSettingsSource = envGuildSettings();

export const currentLimits = (): Limits => guildSettings.current().limits;

const derived = <T>(build: (settings: GuildSettings) => T) => {
    const cache = new WeakMap<GuildSettings, T>();
    return (settings: GuildSettings): T => {
        if (!cache.has(settings)) cache.set(settings, build(settings));
        return cache.get(settings) as T;
    };
};

const ruleOf = ({ key: _key, id: _id, crew: _crew, ...rule }: RoleSetting): RoleRule => rule;

export const rulesOf = derived((settings): RoleRules =>
    Object.fromEntries(settings.roles.map((role) => [role.id, ruleOf(role)])),
);

export const crewRoleIdsOf = derived((settings): readonly string[] =>
    settings.roles.filter((role) => role.crew).map((role) => role.id),
);

export const accessOf = derived((settings): AccessConfig => ({
    OWNER_ROLE_ID: settings.ownerRoleId,
    MANAGER_ROLE_IDS: settings.managerRoleIds,
    ADMIN_USER_IDS: settings.adminUserIds,
}));

export const roleNamesOf = derived(
    (settings): ReadonlyMap<string, string> =>
        new Map(settings.roles.map((role) => [role.id, role.name.replaceAll('_', ' ')])),
);
