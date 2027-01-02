import type { StoredTask } from '../../DB/Schemas/assignment.ts';
import { type ReminderType, TASK_STATUS } from '../domain/model.ts';
import { dueReminder, reminderWindow } from '../domain/reminders.ts';
import type { RepositoryDependencies } from './dependencies.ts';
import { toTask } from './mappers.ts';
import { pagesByDeadline, SCAN_PAGE } from './taskSchedule.ts';
import type { ScheduledTask, TaskRepository } from './types.ts';

type TaskReminders = Pick<TaskRepository, 'dueReminders' | 'remindable' | 'markReminderSent' | 'postpone'>;

const REMINDER_FIELDS: Record<ReminderType, Partial<StoredTask>> = {
    first: { firstReminderSent: true },
    final: { firstReminderSent: true, finalReminderSent: true },
};

const unreminded = (until: Date) => ({
    status: TASK_STATUS.Pending,
    deadline: { $lte: until },
    finalReminderSent: { $ne: true },
});

export const createTaskReminders = ({ tasks, clock }: RepositoryDependencies): TaskReminders => ({
    async *dueReminders(thresholds, size = SCAN_PAGE) {
        const now = clock.now();
        const filter = unreminded(new Date(now.getTime() + reminderWindow(thresholds)));
        for await (const page of pagesByDeadline(tasks, filter, size)) {
            const due = page
                .map((task) => dueReminder(toTask(task), thresholds, now))
                .filter((reminder) => reminder !== null);
            if (due.length > 0) yield due;
        }
    },

    remindable: async (discordUserIds, until) => {
        const found = await tasks
            .find({ discordUserId: { $in: discordUserIds }, ...unreminded(until) })
            .sort({ deadline: 1, _id: 1 })
            .lean<StoredTask[]>();
        return found.map(toTask) as ScheduledTask[];
    },

    markReminderSent: async (id, reminderType, deadline) => {
        await tasks.updateOne({ _id: id, deadline }, REMINDER_FIELDS[reminderType]);
    },

    postpone: async (id, { from, to }) => {
        const { modifiedCount } = await tasks.updateOne(
            { _id: id, status: TASK_STATUS.Pending, deadline: from },
            { deadline: to, ...REMINDER_FIELDS.final },
        );
        return modifiedCount === 1;
    },
});
