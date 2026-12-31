import { say } from '../../Config/lines.ts';
import { taskTitle } from '../../Utils/domain/assignments.ts';
import type { ReminderType, Task } from '../../Utils/domain/model.ts';
import { formatStrikes } from '../../Utils/domain/strikes.ts';
import { mention, unix } from './format.ts';

export const reminder = (task: Task, reminderType: ReminderType, daysLeft: number): string => {
    const deadline = String(unix(task.deadline));
    return say(reminderType === 'final' ? 'reminder.final' : 'reminder.first', {
        member: mention(task.discordUserId),
        task: taskTitle(task),
        role: task.roleName,
        days: daysLeft,
        deadline: `<t:${deadline}:F>`,
        remaining: `<t:${deadline}:R>`,
    });
};

export const deadlineMissed = (task: Task, strikes: number, added: boolean, limit: number): string =>
    say(added ? 'reminder.missed' : 'reminder.missedAtLimit', {
        member: mention(task.discordUserId),
        task: taskTitle(task),
        strikes: formatStrikes(strikes, limit),
    });
