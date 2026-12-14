import { REMINDER_THRESHOLDS } from '../../Config/roleTable.ts';
import { thresholdFor } from '../../Utils/domain/reminders.ts';
import { localDatabase } from '../scale/guard.js';

export const REHEARSAL_DATABASE = 'sekai_rehearsal';
export const TEST_PREFIX = 'sekai_test';
export const MOMENTS = ['first', 'final', 'overdue'];

export const rehearsalDatabase = (uri) =>
    localDatabase(uri, {
        allowed: (name) => name === REHEARSAL_DATABASE || name.startsWith(TEST_PREFIX),
        tools: 'the rehearsal tools',
        rule: `it must be ${REHEARSAL_DATABASE} or start with ${TEST_PREFIX}`,
    });

export const deadlineFor = (task, moment, now) => {
    if (moment === 'overdue') return new Date(now.getTime() - 60_000);
    const { firstReminder, finalReminder } = thresholdFor(task, task.deadline, REMINDER_THRESHOLDS);
    const remaining = moment === 'first' ? (firstReminder + finalReminder) / 2 : finalReminder / 2;
    return new Date(now.getTime() + remaining);
};

const when = (date) => (date ? date.toISOString().replace('T', ' ').slice(0, 16) : 'paused');

export const describeTask = (task) =>
    `${String(task._id)}  ${task.roleName} ${task.taskType}  ${task.taskName || '(no name)'}  due ${when(task.deadline)}`;

export const pendingTasks = (tasks, discordUserId) =>
    tasks.find({ discordUserId, status: 'PENDING' }).sort({ assignedAt: 1 }).toArray();

export const moveDeadline = async (tasks, id, moment, now = new Date()) => {
    if (!MOMENTS.includes(moment)) throw new Error(`--at must be one of ${MOMENTS.join(', ')}`);
    const task = await tasks.findOne({ _id: id });
    if (!task) throw new Error(`no task ${String(id)}`);
    if (task.status !== 'PENDING') throw new Error(`task ${String(id)} is ${task.status}, not pending`);
    if (!task.deadline) throw new Error(`task ${String(id)} is paused for a hiatus; end the hiatus first`);
    const deadline = deadlineFor(task, moment, now);
    await tasks.updateOne(
        { _id: id, status: 'PENDING' },
        { $set: { deadline, firstReminderSent: false, finalReminderSent: false } },
    );
    return { ...task, deadline };
};
