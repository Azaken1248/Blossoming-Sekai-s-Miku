import { EmbedBuilder } from 'discord.js';
import { say } from '../../Config/lines.ts';
import { taskTitle } from '../../Utils/domain/assignments.ts';
import type { ActiveTasks, WaitingSince } from '../../Services/memberService.ts';
import type { Task } from '../../Utils/domain/model.ts';
import { clip, dueAt, dueFull, FIELD_LIMIT, mention, paged } from './format.ts';
import type { Reply } from './permissions.ts';
import type { Wording } from './refusals.ts';

export const TASKS_REFUSALS: Wording = {
    MEMBER_NOT_FOUND: () => say('tasks.notFound'),
    MEMBER_DEBOARDED: () => say('tasks.deboarded'),
};

export const noTasks = (targetId: string): Reply => ({ content: say('tasks.none', { member: mention(targetId) }) });
export const noActiveTasks = (targetId: string): Reply => ({
    content: say('tasks.noneActive', { member: mention(targetId) }),
});

const taskField = (task: Task, waiting: WaitingSince) => {
    const deadline = [
        dueFull(task.deadline),
        ...(task.hasExtended ? [say('task.extended')] : []),
        ...(task.status === 'LATE' ? [say('tasks.late')] : []),
    ].join(' ');
    let value = say('tasks.details', { type: task.taskType, role: task.roleName || say('tasks.noRole'), deadline });
    const since = waiting.get(task.id);
    if (since) value += `\n${say('task.waiting', { since: dueAt(since, 'F') })}`;
    if (task.description) value += `\n${say('task.description', { description: task.description })}`;
    return { name: taskTitle(task), value: clip(value, FIELD_LIMIT), inline: false };
};

export const activeTasks = ({ member, tasks, waiting }: ActiveTasks) =>
    paged(
        () =>
            new EmbedBuilder()
                .setTitle(say('tasks.title', { username: String(member.username) }))
                .setDescription(say('tasks.text'))
                .setColor(0x39c5bb),
        tasks.map((task) => taskField(task, waiting)),
    );
