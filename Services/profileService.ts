import { avatarUrl, pickRoles, tallyTasks } from '../Utils/domain/profile.ts';
import type { TaskGroup } from '../Utils/domain/taskGroups.ts';
import { pageFrom, type PageRequest } from '../Utils/domain/cursor.ts';
import type { DescriptionFacts } from '../Utils/domain/description.ts';

export interface GuildPerson {
    readonly displayName: string | null;
    readonly avatarUrl: string | null;
    readonly roleNames: readonly string[];
}

export interface DiscordAvatar {
    readonly avatarUrl: string | null;
}

export interface GuildLookup {
    readonly avatar: (discordId: string) => Promise<DiscordAvatar>;
    readonly roles: () => Promise<ReadonlyMap<string, string> | null>;
    readonly find: (discordId: string) => Promise<GuildPerson | null>;
}

export interface StoredMember {
    readonly discordId: string;
    readonly username?: string;
    readonly strikes?: number;
    readonly isOnHiatus?: boolean;
    readonly roles?: unknown;
    readonly [field: string]: unknown;
}

export interface ProfileRecords {
    readonly listUsers: (options: {
        readonly limit?: unknown;
        readonly search?: string | null | undefined;
    }) => Promise<StoredMember[]>;
    readonly pageUsers: (options: { readonly search: string; readonly page: PageRequest }) => Promise<StoredMember[]>;
    readonly summaryRecord: (discordId: string) => Promise<StoredMember | null>;
    readonly storedMember: (discordId: string) => Promise<StoredMember | null>;
    readonly profile: (discordId: string) => Promise<StoredMember | null>;
    readonly taskGroups: (discordId: string) => Promise<TaskGroup[]>;
}

export type { DescriptionFacts } from '../Utils/domain/description.ts';

interface Dependencies {
    readonly records: ProfileRecords;
    readonly guild: GuildLookup;
    readonly roleName: (stored: string) => string | undefined;
    readonly describe: (facts: DescriptionFacts) => string;
}

const SUMMARY_TASK_ROLES = 3;

type RosterOptions = Parameters<ProfileRecords['listUsers']>[0];

export const ROSTER_SORT = '-joinedAt';

export interface RosterPageInput {
    readonly search: string;
    readonly limit: number;
    readonly cursor?: string | undefined;
}
type RoleNamer = (roles: unknown) => string[];

const nameOf = (member: StoredMember, person: GuildPerson | null) =>
    person?.displayName || member.username || 'Unknown User';

const namedRoles =
    (roleName: Dependencies['roleName']): RoleNamer =>
    (roles) =>
        (Array.isArray(roles) ? (roles as string[]) : []).flatMap((stored) => {
            const name = roleName(stored) || stored;
            return name && name !== '@everyone' ? [name] : [];
        });

const describer =
    (describe: Dependencies['describe']) =>
    (member: StoredMember, username: string, tasksCompleted: number, topTaskRoles: readonly string[]) =>
        describe({
            username,
            strikes: member.strikes || 0,
            isOnHiatus: Boolean(member.isOnHiatus),
            tasksCompleted,
            topTaskRoles,
        });

const lookUpWith =
    ({ records, guild }: Dependencies, storedRoles: RoleNamer) =>
    async (member: StoredMember, topRoles: number) => {
        const tally = tallyTasks(await records.taskGroups(member.discordId), topRoles);
        const discord = await guild.avatar(member.discordId);
        const stored = storedRoles(member.roles);
        const person = await guild.find(member.discordId);
        return {
            tally,
            stored,
            person,
            actualRoles: pickRoles(person?.roleNames ?? [], stored, tally.topTaskRoles),
            username: nameOf(member, person),
            avatarUrl: person?.avatarUrl || discord.avatarUrl,
        };
    };

type LookUp = ReturnType<typeof lookUpWith>;
type Describer = ReturnType<typeof describer>;

interface StoredDiscord {
    readonly displayName?: string | null;
    readonly avatar?: string | null;
    readonly roleIds?: readonly string[];
}

const enrichWith =
    ({ guild }: Dependencies, storedRoles: RoleNamer) =>
    async (users: readonly StoredMember[]) => {
        const roles = await guild.roles();
        return users.map(({ discord, ...user }) => {
            const stored = storedRoles(user.roles);
            if (!roles) return { ...user, storedRoles: stored, actualRoles: stored };
            const { displayName, avatar, roleIds } = (discord ?? {}) as StoredDiscord;
            const live = roleIds
                ? roleIds.flatMap((roleId) => {
                      const name = roles.get(roleId);
                      return name && name !== '@everyone' ? [name] : [];
                  })
                : [];
            return {
                ...user,
                username: displayName || user.username || 'Unknown User',
                avatarUrl: avatarUrl(user.discordId, avatar),
                storedRoles: stored,
                actualRoles: live.length ? live : stored,
            };
        });
    };

const summaryWith =
    (records: ProfileRecords, lookUp: LookUp, descriptionOf: Describer) => async (discordId: string) => {
        const member = await records.summaryRecord(discordId);
        if (!member) return null;
        const found = await lookUp(member, SUMMARY_TASK_ROLES);
        const { tasksCompleted } = found.tally;
        const topTaskRoles = found.tally.topTaskRoles.length
            ? found.tally.topTaskRoles
            : found.actualRoles.slice(0, SUMMARY_TASK_ROLES);
        return {
            ...member,
            username: found.username,
            avatarUrl: found.avatarUrl,
            storedRoles: found.stored,
            actualRoles: found.actualRoles,
            totalAssignments: found.tally.total,
            tasksCompleted,
            topTaskRoles,
            mikuDescription: descriptionOf(member, found.username, tasksCompleted, topTaskRoles),
            isGuildMember: Boolean(found.person),
        };
    };

export interface CardFacts {
    readonly discordId: string;
    readonly username: string;
    readonly avatarUrl: string | null;
    readonly isOnHiatus: boolean;
    readonly isDeboarded: boolean;
    readonly strikes: number;
    readonly joinedAt: unknown;
    readonly description: string;
    readonly serverRoles: readonly string[];
    readonly workRoles: readonly string[];
    readonly tasksCompleted: number;
}

const cardWith =
    (records: ProfileRecords, lookUp: LookUp, descriptionOf: Describer) =>
    async (discordId: string): Promise<CardFacts | null> => {
        const member = await records.storedMember(discordId);
        if (!member) return null;
        const { tally, actualRoles, username, avatarUrl } = await lookUp(member, SUMMARY_TASK_ROLES);
        return {
            discordId: member.discordId,
            username,
            avatarUrl: avatarUrl || null,
            isOnHiatus: Boolean(member.isOnHiatus),
            isDeboarded: Boolean(member['isDeboarded']),
            strikes: member.strikes || 0,
            joinedAt: member['joinedAt'] ?? null,
            description: descriptionOf(member, username, tally.tasksCompleted, tally.topTaskRoles),
            serverRoles: actualRoles,
            workRoles: tally.topTaskRoles,
            tasksCompleted: tally.tasksCompleted,
        };
    };

export const createProfileService = (dependencies: Dependencies) => {
    const { records } = dependencies;
    const storedRoles = namedRoles(dependencies.roleName);
    const lookUp = lookUpWith(dependencies, storedRoles);
    const descriptionOf = describer(dependencies.describe);
    const enrich = enrichWith(dependencies, storedRoles);
    return {
        record: async (discordId: string) => records.profile(discordId),
        storedMember: async (discordId: string) => records.storedMember(discordId),
        roster: async (options: RosterOptions) => enrich(await records.listUsers(options)),
        rosterPage: async ({ search, limit, cursor }: RosterPageInput) => {
            const page: PageRequest = { sort: ROSTER_SORT, limit, cursor };
            const { data, next } = pageFrom(await records.pageUsers({ search, page }), page);
            return { data: await enrich(data), next };
        },
        summary: summaryWith(records, lookUp, descriptionOf),
        card: cardWith(records, lookUp, descriptionOf),
    };
};

export type ProfileService = ReturnType<typeof createProfileService>;
