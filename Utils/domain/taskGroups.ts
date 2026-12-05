import { TASK_STATUS, type TaskStatus } from './model.ts';

export interface TaskGroup {
    readonly status: string | null;
    readonly roleName: string | null;
    readonly month: string | null;
    readonly onTime: boolean | null;
    readonly count: number;
    readonly extensions: number;
    readonly first: string;
}

export interface StatusCount {
    readonly status: string | null;
    readonly count: number;
}

export interface StatusCounts {
    readonly total: number;
    readonly pending: number;
    readonly completed: number;
    readonly late: number;
    readonly excused: number;
}

export const statusOf = ({ status }: Pick<StatusCount, 'status'>): string => status ?? TASK_STATUS.Pending;

export const countOf = (rows: readonly Pick<StatusCount, 'count'>[]): number =>
    rows.reduce((sum, { count }) => sum + count, 0);

export const withStatus = <Row extends Pick<StatusCount, 'status'>>(rows: readonly Row[], status: TaskStatus): Row[] =>
    rows.filter((row) => statusOf(row) === status);

export const statusCounts = (rows: readonly StatusCount[]): StatusCounts => ({
    total: countOf(rows),
    pending: countOf(withStatus(rows, TASK_STATUS.Pending)),
    completed: countOf(withStatus(rows, TASK_STATUS.Completed)),
    late: countOf(withStatus(rows, TASK_STATUS.Late)),
    excused: countOf(withStatus(rows, TASK_STATUS.Excused)),
});
