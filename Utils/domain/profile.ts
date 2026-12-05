import { TASK_STATUS } from './model.ts';
import { countOf, withStatus, type TaskGroup } from './taskGroups.ts';

export interface TaskTally {
    readonly total: number;
    readonly tasksCompleted: number;
    readonly topTaskRoles: string[];
}

const byFirstSeen = (left: TaskGroup, right: TaskGroup): number => left.first.localeCompare(right.first);

export const tallyTasks = (groups: readonly TaskGroup[], top: number): TaskTally => {
    const roles = new Map<string, number>();
    for (const { roleName, count } of [...groups].sort(byFirstSeen)) {
        const role = roleName || 'Unknown';
        roles.set(role, (roles.get(role) ?? 0) + count);
    }
    return {
        total: countOf(groups),
        tasksCompleted: countOf(withStatus(groups, TASK_STATUS.Completed)),
        topTaskRoles: [...roles]
            .sort(([, left], [, right]) => right - left)
            .slice(0, top)
            .map(([role]) => role),
    };
};

export const pickRoles = (
    guildRoles: readonly string[],
    storedRoles: readonly string[],
    taskRoles: readonly string[],
): readonly string[] => {
    if (guildRoles.length > 0) return guildRoles;
    return storedRoles.length > 0 ? storedRoles : taskRoles;
};

export const avatarUrl = (discordId: string | undefined, hash: string | null | undefined): string | null => {
    if (!discordId || !hash) return null;
    const extension = hash.startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/avatars/${discordId}/${hash}.${extension}?size=512`;
};
