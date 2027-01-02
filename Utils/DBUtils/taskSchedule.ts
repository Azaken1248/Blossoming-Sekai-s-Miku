import type { Model, QueryFilter } from 'mongoose';
import type { StoredTask } from '../../DB/Schemas/assignment.ts';
import { TASK_STATUS } from '../domain/model.ts';
import type { RepositoryDependencies } from './dependencies.ts';
import { toTask } from './mappers.ts';
import type { TaskRepository } from './types.ts';

type TaskSchedule = Pick<TaskRepository, 'overdue' | 'lateNotices' | 'markLateNoticePosted' | 'clearLateNotice'>;

export const SCAN_PAGE = 50;

const resumeAfter = (last: StoredTask | undefined): QueryFilter<StoredTask> =>
    last ? { deadline: { $gte: last.deadline }, $nor: [{ deadline: last.deadline, _id: { $lte: last._id } }] } : {};

export async function* pagesByDeadline(tasks: Model<StoredTask>, filter: QueryFilter<StoredTask>, size: number) {
    let last: StoredTask | undefined;
    let page: StoredTask[];
    do {
        page = await tasks
            .find({ $and: [filter, resumeAfter(last)] })
            .sort({ deadline: 1, _id: 1 })
            .limit(size)
            .lean<StoredTask[]>();
        if (page.length > 0) yield page;
        last = page.at(-1);
    } while (page.length === size);
}

async function* pagesById(tasks: Model<StoredTask>, filter: QueryFilter<StoredTask>, size: number) {
    let last: StoredTask | undefined;
    let page: StoredTask[];
    do {
        page = await tasks
            .find(last ? { $and: [filter, { _id: { $gt: last._id } }] } : filter)
            .sort({ _id: 1 })
            .limit(size)
            .lean<StoredTask[]>();
        if (page.length > 0) yield page;
        last = page.at(-1);
    } while (page.length === size);
}

export const createTaskSchedule = ({ tasks, clock }: RepositoryDependencies): TaskSchedule => ({
    async *overdue(size = SCAN_PAGE) {
        const filter = { status: TASK_STATUS.Pending, deadline: { $lt: clock.now() }, finalReminderSent: true };
        for await (const page of pagesByDeadline(tasks, filter, size)) yield page.map(toTask);
    },

    async *lateNotices(size = SCAN_PAGE) {
        for await (const page of pagesById(tasks, { lateNotice: true }, size)) {
            yield page.map((task) => ({
                task: toTask(task),
                strikes: task.lateStrikes ?? 0,
                added: task.lateStrikeAdded !== false,
                posted: task.lateNoticePosted === true,
            }));
        }
    },

    markLateNoticePosted: async (id) => {
        await tasks.updateOne({ _id: id }, { lateNoticePosted: true });
    },

    clearLateNotice: async (id) => {
        await tasks.updateOne(
            { _id: id },
            { $unset: { lateNotice: 1, lateStrikes: 1, lateStrikeAdded: 1, lateNoticePosted: 1 } },
        );
    },
});
