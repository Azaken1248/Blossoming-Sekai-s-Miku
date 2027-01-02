import { EmbedBuilder } from 'discord.js';
import { say } from '../../Config/lines.ts';
import type { ExtensionOutcome } from '../../Services/extensionService.ts';
import { taskTitle } from '../../Utils/domain/assignments.ts';
import { msToDays } from '../../Utils/domain/extensions.ts';
import type { Task } from '../../Utils/domain/model.ts';
import { dueAt, listWithin, mention } from './format.ts';
import type { Reply } from './permissions.ts';
import { privately } from './private.ts';
import type { Wording } from './refusals.ts';
import { decisionRow } from './submission.ts';

const TASK_LIST_LIMIT = 1700;

export const extensionRefusals = (perTask: number): Wording => ({
    ALREADY_EXTENDED: () => say('extension.used', { limit: perTask }),
    CONFIG_MISSING_ROLE: (_details, { message }) => say('error.settings', { problem: message }),
    DEADLINE_PASSED: ({ title }) => say('extension.deadlinePassed', { task: title }),
    NO_PENDING_TASKS: () => say('extension.noTasks'),
    REASON_REQUIRED: () => say('extension.reasonMissing'),
    TASK_AMBIGUOUS: ({ tasks }) => {
        const items = tasks.map((task) =>
            say('extension.whichTaskItem', { task: taskTitle(task), role: task.roleName }),
        );
        return say('extension.whichTask', { tasks: listWithin(items, TASK_LIST_LIMIT) });
    },
    TASK_NAME_UNKNOWN: ({ taskName }) => say('extension.taskUnknown', { name: taskName }),
    TASK_PAUSED: () => say('extension.paused'),
});

export const extensionReview = (
    discordId: string,
    { task, extensionMs, request }: ExtensionOutcome,
    reason: string,
) => {
    const embed = new EmbedBuilder()
        .setTitle(say('extension.cardTitle'))
        .setColor(0x39c5bb)
        .setDescription(say('extension.cardText', { member: mention(discordId) }))
        .addFields(
            { name: say('field.task'), value: taskTitle(task), inline: true },
            { name: say('field.role'), value: task.roleName, inline: true },
            {
                name: say('extension.cardLength'),
                value: say('extension.cardDays', { days: msToDays(extensionMs) }),
                inline: true,
            },
            { name: say('extension.cardDeadline'), value: dueAt(task.deadline, 'F'), inline: false },
            { name: say('field.reason'), value: reason, inline: false },
        )
        .setTimestamp();
    return { embeds: [embed], components: [decisionRow('extension', request.id)] };
};

export const extensionRequested = (task: Task): Reply => ({
    content: say('extension.sent', { task: taskTitle(task) }),
});

export const extensionWaiting = (task: Task): Reply =>
    privately({ content: say('extension.waiting', { task: taskTitle(task) }) });
