import { EmbedBuilder } from 'discord.js';
import { say } from '../../Config/lines.ts';
import { taskTitle } from '../../Utils/domain/assignments.ts';
import type { Member, Task } from '../../Utils/domain/model.ts';
import { clip, dueFull, FIELD_LIMIT, mention, paged } from './format.ts';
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

const taskField = (task: Task) => {
    const deadline = [
        dueFull(task.deadline),
        ...(task.hasExtended ? [say('task.extended')] : []),
        ...(task.status === 'LATE' ? [say('tasks.late')] : []),
    ].join(' ');
    let value = say('tasks.details', { type: task.taskType, role: task.roleName || say('tasks.noRole'), deadline });
    if (task.description) value += `\n${say('task.description', { description: task.description })}`;
    return { name: taskTitle(task), value: clip(value, FIELD_LIMIT), inline: false };
};

export const activeTasks = (member: Member, tasks: readonly Task[]) =>
    paged(
        () =>
            new EmbedBuilder()
                .setTitle(say('tasks.title', { username: String(member.username) }))
                .setDescription(say('tasks.text'))
                .setColor(0x39c5bb),
        tasks.map(taskField),
    );
