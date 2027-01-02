import type { Collection } from 'mongodb';
import { Types } from 'mongoose';
import type { StoredTask } from '../DB/Schemas/assignment.ts';
import { MINUTE } from '../Utils/domain/durations.ts';
import type { ReminderThresholds, Task } from '../Utils/domain/model.ts';
import { thresholdFor } from '../Utils/domain/reminders.ts';

export const MOMENTS = ['first', 'final', 'overdue', 'missed'] as const;
export type Moment = (typeof MOMENTS)[number];

export type Tasks = Collection<StoredTask>;

const isMoment = (value: string): value is Moment => (MOMENTS as readonly string[]).includes(value);

export const deadlineFor = (
    task: StoredTask & { deadline: Date },
    moment: Moment,
    now: Date,
    thresholds: ReminderThresholds,
): Date => {
    if (moment === 'overdue' || moment === 'missed') return new Date(now.getTime() - MINUTE);
    const { firstReminder, finalReminder } = thresholdFor(task as unknown as Task, task.deadline, thresholds);
    const remaining = moment === 'first' ? (firstReminder + finalReminder) / 2 : finalReminder * 0.75;
    return new Date(now.getTime() + remaining);
};

const when = (date: Date | null): string =>
    date ? `due ${date.toISOString().replace('T', ' ').slice(0, 16)} UTC` : 'paused';

export const describeTask = (task: StoredTask): string =>
    `${String(task._id)}  ${String(task.roleName)} ${task.taskType}  ${task.taskName || '(no name)'}  ${when(task.deadline)}`;

export const pendingTasks = (tasks: Tasks, discordUserId: string): Promise<StoredTask[]> =>
    tasks.find({ discordUserId, status: 'PENDING' }).sort({ assignedAt: 1 }).toArray();

export const moveDeadline = async (
    tasks: Tasks,
    id: string,
    moment: string,
    thresholds: ReminderThresholds,
    now = new Date(),
): Promise<StoredTask> => {
    if (!isMoment(moment)) throw new RangeError(`--at must be one of ${MOMENTS.join(', ')}`);
    if (!Types.ObjectId.isValid(id)) throw new RangeError(`"${id}" is not a task id`);
    const _id = new Types.ObjectId(id);
    const task = await tasks.findOne({ _id });
    if (!task) throw new RangeError(`no task ${id}`);
    if (task.status !== 'PENDING') throw new RangeError(`task ${id} is ${String(task.status)}, not pending`);
    if (!task.deadline) throw new RangeError(`task ${id} is paused for a hiatus; end the hiatus first`);
    const deadline = deadlineFor({ ...task, deadline: task.deadline }, moment, now, thresholds);
    const reminded = moment === 'overdue';
    await tasks.updateOne(
        { _id, status: 'PENDING' },
        { $set: { deadline, firstReminderSent: reminded, finalReminderSent: reminded } },
    );
    return { ...task, deadline };
};
