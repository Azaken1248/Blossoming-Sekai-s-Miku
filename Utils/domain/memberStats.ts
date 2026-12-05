import { TASK_STATUS } from './model.ts';
import { countOf, withStatus, type TaskGroup } from './taskGroups.ts';

export const STAT_MONTHS = 12;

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

type Timed = TaskGroup & { readonly month: string };

const isTimed = (group: TaskGroup): group is Timed => group.month !== null;

const tally = <Row extends TaskGroup>(rows: readonly Row[], keyOf: (row: Row) => string): Map<string, number> => {
    const counts = new Map<string, number>();
    for (const row of rows) counts.set(keyOf(row), (counts.get(keyOf(row)) ?? 0) + row.count);
    return counts;
};

const monthlyOf = (timed: readonly Timed[], now: Date): MonthCount[] => {
    const counts = tally(timed, ({ month }) => month);
    return lastMonths(now).map((month) => ({ month, completed: counts.get(month) ?? 0 }));
};

const byRoleOf = (completed: readonly TaskGroup[]): RoleCount[] =>
    [...tally(completed, ({ roleName }) => roleName ?? '')]
        .map(([roleName, count]) => ({ roleName, completed: count }))
        .sort((left, right) => right.completed - left.completed || left.roleName.localeCompare(right.roleName));

export const memberStats = (groups: readonly TaskGroup[], now: Date): MemberStats => {
    const completed = withStatus(groups, TASK_STATUS.Completed);
    const timed = completed.filter(isTimed);
    const onTime = countOf(timed.filter(({ onTime }) => onTime === true));
    const timedCount = countOf(timed);
    return {
        total: countOf(groups),
        open: countOf(withStatus(groups, TASK_STATUS.Pending)),
        overdue: countOf(withStatus(groups, TASK_STATUS.Late)),
        completed: countOf(completed),
        completedOnTime: onTime,
        completedLate: timedCount - onTime,
        excused: countOf(withStatus(groups, TASK_STATUS.Excused)),
        onTimeRate: timedCount === 0 ? null : Math.round((onTime / timedCount) * 100),
        extensionsUsed: groups.reduce((sum, { extensions }) => sum + extensions, 0),
        monthly: monthlyOf(timed, now),
        byRole: byRoleOf(completed),
    };
};
