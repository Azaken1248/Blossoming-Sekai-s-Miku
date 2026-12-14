import type { DueReminder, ReminderThresholds, Task } from './model.ts';

export const thresholdFor = (task: Task, deadline: Date, thresholds: ReminderThresholds) => {
    const duration = task.durationMs ?? deadline.getTime() - task.assignedAt.getTime();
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
    if (task.finalReminderSent || !task.deadline) return null;
    const remaining = task.deadline.getTime() - now.getTime();
    const { firstReminder, finalReminder } = thresholdFor(task, task.deadline, thresholds);
    if (remaining <= finalReminder) return { task, reminderType: 'final' };
    if (!task.firstReminderSent && remaining <= firstReminder) return { task, reminderType: 'first' };
    return null;
};
