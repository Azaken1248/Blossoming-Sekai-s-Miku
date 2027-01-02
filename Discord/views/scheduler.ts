import { say } from '../../Config/lines.ts';
import type { ReminderGroup } from '../../Services/reminderService.ts';
import { taskTitle } from '../../Utils/domain/assignments.ts';
import { DAY, HOUR } from '../../Utils/domain/durations.ts';
import type { Task } from '../../Utils/domain/model.ts';
import { formatStrikes } from '../../Utils/domain/strikes.ts';
import { chunkLines, dueAt, mention } from './format.ts';

type Reminder = ReminderGroup['reminders'][number];

const MESSAGE_LIMIT = 1900;

const about = (task: Task) => ({
    task: taskTitle(task),
    role: task.roleName,
    deadline: dueAt(task.deadline, 'F'),
    remaining: dueAt(task.deadline, 'R'),
});

const reminderForOne = ({ task, postponedFrom }: Reminder, type: ReminderGroup['reminderType'], now: number) => ({
    text: say(type === 'final' ? 'reminder.final' : 'reminder.first', {
        ...about(task),
        member: mention(task.discordUserId),
        days: Math.ceil((task.deadline.getTime() - now) / DAY),
    }),
    sorry: postponedFrom ? ('reminder.postponed' as const) : null,
});

const reminderForMany = (reminders: readonly Reminder[], type: ReminderGroup['reminderType'], member: string) => ({
    text: say(type === 'final' ? 'reminder.finalMany' : 'reminder.firstMany', {
        member: mention(member),
        count: reminders.length,
        tasks: reminders
            .map(({ task, postponedFrom }) =>
                say(postponedFrom ? 'reminder.itemPostponed' : 'reminder.item', about(task)),
            )
            .join('\n'),
    }),
    sorry: reminders.some(({ postponedFrom }) => postponedFrom) ? ('reminder.postponedMany' as const) : null,
});

export const reminder = ({ reminderType, reminders }: ReminderGroup, graceMs: number, now: number): string => {
    const [first, ...others] = reminders as readonly [Reminder, ...Reminder[]];
    const { text, sorry } =
        others.length === 0
            ? reminderForOne(first, reminderType, now)
            : reminderForMany(reminders, reminderType, first.task.discordUserId);
    return sorry ? `${text}\n${say(sorry, { hours: graceMs / HOUR })}` : text;
};

export const postponedLog = (tasks: readonly Task[], graceMs: number) =>
    chunkLines(
        [
            ...say('reminder.postponedLog', { hours: graceMs / HOUR }).split('\n'),
            ...tasks.map((task) =>
                say('reminder.postponedItem', { ...about(task), member: mention(task.discordUserId) }),
            ),
        ],
        MESSAGE_LIMIT,
    ).map((content) => ({ content, allowedMentions: { parse: [] } }));

export const deadlineMissed = (task: Task, strikes: number, added: boolean, limit: number): string =>
    say(added ? 'reminder.missed' : 'reminder.missedAtLimit', {
        member: mention(task.discordUserId),
        task: taskTitle(task),
        strikes: formatStrikes(strikes, limit),
    });
