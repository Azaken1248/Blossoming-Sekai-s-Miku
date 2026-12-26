import { EmbedBuilder } from 'discord.js';
import { taskTitle } from '../../Utils/domain/assignments.ts';
import type { Member, Task } from '../../Utils/domain/model.ts';
import { clip, dueFull, FIELD_LIMIT, paged } from './format.ts';
import type { Reply } from './permissions.ts';
import type { Wording } from './refusals.ts';

export const TASKS_REFUSALS: Wording = {
    MEMBER_NOT_FOUND: () => 'User not found.',
    MEMBER_DEBOARDED: () =>
        `This member has been deboarded and is no longer part of the active SEKAI. Their completed tasks are archived for remembrance~ ✨`,
};

export const noTasks = (targetId: string): Reply => ({ content: `<@${targetId}> has no tasks.` });
export const noActiveTasks = (targetId: string): Reply => ({ content: `<@${targetId}> has no active tasks.` });

const taskField = (task: Task) => {
    const deadline = dueFull(task.deadline);
    const extended = task.hasExtended ? ' [Extended]' : '';
    const late = task.status === 'LATE' ? ' ⚠️ [LATE]' : '';
    const role = task.roleName || 'N/A';
    let value = `**Type:** ${task.taskType}\n**Role:** ${role}\n**Deadline:** ${deadline}${extended}${late}`;
    if (task.description) value += `\n**Description:** ${task.description}`;
    return { name: taskTitle(task), value: clip(value, FIELD_LIMIT), inline: false };
};

export const activeTasks = (member: Member, tasks: readonly Task[]) =>
    paged(
        () =>
            new EmbedBuilder()
                .setTitle(`🎶 ${String(member.username)}'s Active Tasks ♪`)
                .setDescription("Here are all the wonderful things you're working on! Keep up the great work~ ✨")
                .setColor(0x39c5bb),
        tasks.map(taskField),
    );
