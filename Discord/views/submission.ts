import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, StringSelectMenuBuilder } from 'discord.js';
import { taskTitle } from '../../Utils/domain/assignments.ts';
import type { Task } from '../../Utils/domain/model.ts';
import { dueAt } from './format.ts';
import type { Reply } from './permissions.ts';
import { privately } from './private.ts';
import type { Wording } from './refusals.ts';

export const decisionRow = (action: string, id: string) =>
    new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`${action}_approve_${id}`).setLabel('Approve').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`${action}_deny_${id}`).setLabel('Deny').setStyle(ButtonStyle.Danger),
    );

const MENU_OPTIONS = 25;
const MENUS = 5;

const taskMenu = (discordId: string, tasks: readonly Task[], start: number) => {
    const listed = tasks.slice(start, start + MENU_OPTIONS);
    const range = `Tasks ${String(start + 1)} to ${String(start + listed.length)}: select task(s) to submit...`;
    const select = new StringSelectMenuBuilder()
        .setCustomId(`submit_select_${discordId}${start === 0 ? '' : `_${String(start)}`}`)
        .setPlaceholder(tasks.length > MENU_OPTIONS ? range : 'Select task(s) to submit...')
        .setMinValues(1)
        .setMaxValues(listed.length)
        .addOptions(
            listed.map((task) => ({
                label: `${taskTitle(task).substring(0, 90)}${task.status === 'LATE' ? ' [LATE]' : ''}`,
                description: `Role: ${task.roleName} | Due: ${task.deadline ? task.deadline.toLocaleDateString() : 'Paused'}`,
                value: task.id,
            })),
        );
    return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select);
};

const pickerText = (total: number, shown: number): string =>
    [
        '✨ Please select the task(s) you want to submit:',
        ...(total > MENU_OPTIONS
            ? ['Each menu sends its tasks as soon as you pick. Use `/submit` again for tasks in another menu.']
            : []),
        ...(total > shown
            ? [`Showing ${String(shown)} of ${String(total)} tasks. For any other, use \`/submit task:<task_name>\`.`]
            : []),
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
    NO_PENDING_TASKS: () => '⚠️ No pending assignments found for this user.',
    TASK_GONE: () => '⚠️ Task not found. It might have been already submitted or removed.',
    TASK_NAME_UNKNOWN: ({ taskName }) => `⚠️ Task '${taskName}' not found. Use \`/tasks\` to see available tasks.`,
};

const reviewEmbed = (discordId: string, task: Task, isLate: boolean) =>
    new EmbedBuilder()
        .setTitle(isLate ? '⚠️ Late Submission Ready for Review! ♪' : '✨ Submission Ready for Review! ♪')
        .setColor(isLate ? 0xfab387 : 0x39c5bb)
        .setDescription(
            isLate
                ? `<@${discordId}> has finished their task, although it was submitted after the deadline. Let's take a look~ 🎉`
                : `Yay! <@${discordId}> has finished their task and it's ready to shine! Let's take a look at this amazing work~ 🎉`,
        )
        .addFields(
            { name: 'Task', value: taskTitle(task), inline: true },
            { name: 'Role', value: task.roleName, inline: true },
            { name: 'Type', value: task.taskType, inline: true },
        )
        .setTimestamp();

export const submissionReview = (discordId: string, task: Task, requestId: string) => {
    const isLate = task.status === 'LATE';
    const embed = reviewEmbed(discordId, task, isLate);
    if (isLate) {
        embed.addFields({ name: '⏰ Original Deadline', value: dueAt(task.deadline, 'R'), inline: true });
    }
    if (task.description) {
        embed.addFields({ name: 'Description', value: task.description, inline: false });
    }
    return { embeds: [embed], components: [decisionRow('submit', requestId)] };
};

export const submitted = (task: Task): Reply => ({
    content: `✅ Yay! Your submission for **${taskTitle(task)}** has been sent for review! Keep up the amazing work~ ♪`,
});

export const submissionWaiting = (task: Task): Reply =>
    privately({
        content: `⏳ **${taskTitle(task)}** is already waiting for review, so I didn't send it again. Hang tight~ ♪`,
    });

const pickLines = (count: number, unreachable: number, waiting: number): string[] => [
    ...(count > 0 || waiting === 0
        ? [`✅ Successfully sent ${String(count)} task(s) for review! Keep up the amazing work~ ♪`]
        : []),
    ...(waiting > 0 ? [`⏳ ${String(waiting)} task(s) already waiting for review, so I didn't send them again~`] : []),
    ...(unreachable > 0
        ? [
              `⚠️ ${String(unreachable)} could not reach the approval channel and were not sent. Please try those again in a little while.`,
          ]
        : []),
];

export const picksSubmitted = (count: number, unreachable: number, waiting: number) => ({
    content: pickLines(count, unreachable, waiting).join('\n'),
    embeds: [],
    components: [],
});
