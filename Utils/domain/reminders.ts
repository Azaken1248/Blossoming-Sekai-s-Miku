import type { DueReminder, ReminderThresholds, Task } from './model.ts';

const thresholdFor = (task: Task, thresholds: ReminderThresholds) => {
    const duration = task.deadline.getTime() - task.assignedAt.getTime();
    if (duration <= thresholds.SHORT_TASK.duration) return thresholds.SHORT_TASK;
    if (duration <= thresholds.MEDIUM_TASK.duration) return thresholds.MEDIUM_TASK;
    return thresholds.LONG_TASK;
};

export const reminderWindow = (thresholds: ReminderThresholds): number =>
    Math.max(
        ...[thresholds.SHORT_TASK, thresholds.MEDIUM_TASK, thresholds.LONG_TASK].flatMap(
            ({ firstReminder, finalReminder }) => [firstReminder, finalReminder],
        ),
    );

export const dueReminder = (task: Task, thresholds: ReminderThresholds, now: Date): DueReminder | null => {
    if (task.finalReminderSent) return null;
    const remaining = task.deadline.getTime() - now.getTime();
    const { firstReminder, finalReminder } = thresholdFor(task, thresholds);
    if (remaining <= finalReminder) return { task, reminderType: 'final' };
    if (!task.firstReminderSent && remaining <= firstReminder) return { task, reminderType: 'first' };
    return null;
};
