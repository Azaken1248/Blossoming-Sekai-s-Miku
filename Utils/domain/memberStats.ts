import { TASK_STATUS, type TaskStatus } from './model.ts';

export const STAT_MONTHS = 12;

export interface StatTask {
    readonly status: TaskStatus;
    readonly roleName: string;
    readonly deadline: Date;
    readonly completedAt: Date | null;
    readonly extensionCount: number;
}

export interface MonthCount {
    readonly month: string;
    readonly completed: number;
}

export interface RoleCount {
    readonly roleName: string;
    readonly completed: number;
}

export interface MemberStats {
    readonly total: number;
    readonly open: number;
    readonly overdue: number;
    readonly completed: number;
    readonly completedOnTime: number;
    readonly completedLate: number;
    readonly excused: number;
    readonly onTimeRate: number | null;
    readonly extensionsUsed: number;
    readonly monthly: readonly MonthCount[];
    readonly byRole: readonly RoleCount[];
}

const monthOf = (date: Date): string => date.toISOString().slice(0, 7);

export const lastMonths = (now: Date, count: number = STAT_MONTHS): string[] =>
    Array.from({ length: count }, (_, index) =>
        monthOf(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (count - 1 - index), 1))),
    );

const countWhere = <T>(items: readonly T[], test: (item: T) => boolean): number => items.filter(test).length;

const tally = (keys: readonly string[]): Map<string, number> => {
    const counts = new Map<string, number>();
    for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
    return counts;
};

type Timed = StatTask & { readonly completedAt: Date };

const isTimed = (task: StatTask): task is Timed => task.completedAt !== null;

const monthlyOf = (timed: readonly Timed[], now: Date): MonthCount[] => {
    const counts = tally(timed.map(({ completedAt }) => monthOf(completedAt)));
    return lastMonths(now).map((month) => ({ month, completed: counts.get(month) ?? 0 }));
};

const byRoleOf = (completed: readonly StatTask[]): RoleCount[] =>
    [...tally(completed.map(({ roleName }) => roleName))]
        .map(([roleName, count]) => ({ roleName, completed: count }))
        .sort((left, right) => right.completed - left.completed || left.roleName.localeCompare(right.roleName));

export const memberStats = (tasks: readonly StatTask[], now: Date): MemberStats => {
    const completed = tasks.filter(({ status }) => status === TASK_STATUS.Completed);
    const timed = completed.filter(isTimed);
    const onTime = countWhere(timed, ({ completedAt, deadline }) => completedAt.getTime() <= deadline.getTime());
    return {
        total: tasks.length,
        open: countWhere(tasks, ({ status }) => status === TASK_STATUS.Pending),
        overdue: countWhere(tasks, ({ status }) => status === TASK_STATUS.Late),
        completed: completed.length,
        completedOnTime: onTime,
        completedLate: timed.length - onTime,
        excused: countWhere(tasks, ({ status }) => status === TASK_STATUS.Excused),
        onTimeRate: timed.length === 0 ? null : Math.round((onTime / timed.length) * 100),
        extensionsUsed: tasks.reduce((sum, { extensionCount }) => sum + extensionCount, 0),
        monthly: monthlyOf(timed, now),
        byRole: byRoleOf(completed),
    };
};
