import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, StringSelectMenuBuilder } from 'discord.js';
import { say } from '../../Config/lines.ts';
import { taskTitle } from '../../Utils/domain/assignments.ts';
import type { Task } from '../../Utils/domain/model.ts';
import { dueAt, mention } from './format.ts';
import type { Reply } from './permissions.ts';
import { privately } from './private.ts';
import type { Wording } from './refusals.ts';

export const decisionRow = (action: string, id: string) =>
    new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId(`${action}_approve_${id}`)
            .setLabel(say('approval.approve'))
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(`${action}_deny_${id}`)
            .setLabel(say('approval.deny'))
            .setStyle(ButtonStyle.Danger),
    );

const MENU_OPTIONS = 25;
const MENUS = 5;

const taskMenu = (discordId: string, tasks: readonly Task[], start: number) => {
    const listed = tasks.slice(start, start + MENU_OPTIONS);
    const range = say('submission.menuRange', { first: start + 1, last: start + listed.length });
    const select = new StringSelectMenuBuilder()
        .setCustomId(`submit_select_${discordId}${start === 0 ? '' : `_${String(start)}`}`)
        .setPlaceholder(tasks.length > MENU_OPTIONS ? range : say('submission.menu'))
        .setMinValues(1)
        .setMaxValues(listed.length)
        .addOptions(
            listed.map((task) => ({
                label: `${taskTitle(task).substring(0, 90)}${task.status === 'LATE' ? ` ${say('task.late')}` : ''}`,
                description: say('submission.menuTask', {
                    role: task.roleName,
                    due: task.deadline ? task.deadline.toLocaleDateString() : say('submission.menuPaused'),
                }),
                value: task.id,
            })),
        );
    return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select);
};

const pickerText = (total: number, shown: number): string =>
    [
        say('submission.pick'),
        ...(total > MENU_OPTIONS ? [say('submission.pickManyMenus')] : []),
        ...(total > shown ? [say('submission.pickCut', { shown, total })] : []),
    ].join('\n');

export const taskPicker = (discordId: string, tasks: readonly Task[]) => {
    const shown = tasks.slice(0, MENU_OPTIONS * MENUS);
    const starts = Array.from({ length: Math.ceil(shown.length / MENU_OPTIONS) }, (_, index) => index * MENU_OPTIONS);
    return {
        content: pickerText(tasks.length, shown.length),
        components: starts.map((start) => taskMenu(discordId, shown, start)),
    };
};

export const SUBMIT_REFUSALS: Wording = {
    NO_PENDING_TASKS: () => say('submission.noTasks'),
    TASK_GONE: () => say('submission.taskGone'),
    TASK_NAME_UNKNOWN: ({ taskName }) => say('submission.taskUnknown', { name: taskName }),
};

const reviewEmbed = (discordId: string, task: Task, isLate: boolean) =>
    new EmbedBuilder()
        .setTitle(say(isLate ? 'submission.cardTitleLate' : 'submission.cardTitle'))
        .setColor(isLate ? 0xfab387 : 0x39c5bb)
        .setDescription(say(isLate ? 'submission.cardTextLate' : 'submission.cardText', { member: mention(discordId) }))
        .addFields(
            { name: say('field.task'), value: taskTitle(task), inline: true },
            { name: say('field.role'), value: task.roleName, inline: true },
            { name: say('field.type'), value: task.taskType, inline: true },
        )
        .setTimestamp();

export const submissionReview = (discordId: string, task: Task, requestId: string) => {
    const isLate = task.status === 'LATE';
    const embed = reviewEmbed(discordId, task, isLate);
    if (isLate) {
        embed.addFields({ name: say('submission.cardDeadline'), value: dueAt(task.deadline, 'R'), inline: true });
    }
    if (task.description) {
        embed.addFields({ name: say('field.description'), value: task.description, inline: false });
    }
    return { embeds: [embed], components: [decisionRow('submit', requestId)] };
};

export const submitted = (task: Task): Reply => ({ content: say('submission.sent', { task: taskTitle(task) }) });

export const submissionWaiting = (task: Task): Reply =>
    privately({ content: say('submission.waiting', { task: taskTitle(task) }) });

const pickLines = (count: number, unreachable: number, waiting: number): string[] => [
    ...(count > 0 || waiting === 0 ? [say('submission.picksSent', { count })] : []),
    ...(waiting > 0 ? [say('submission.picksWaiting', { count: waiting })] : []),
    ...(unreachable > 0 ? [say('submission.picksUnreachable', { count: unreachable })] : []),
];

export const picksSubmitted = (count: number, unreachable: number, waiting: number) => ({
    content: pickLines(count, unreachable, waiting).join('\n'),
    embeds: [],
    components: [],
});
