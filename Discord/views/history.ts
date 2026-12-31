import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import { say } from '../../Config/lines.ts';
import { taskTitle } from '../../Utils/domain/assignments.ts';
import type { Member, Task, TaskStatus } from '../../Utils/domain/model.ts';
import { clip, dueAt, FIELD_LIMIT } from './format.ts';

export interface HistoryFilterView {
    readonly targetUser: { readonly username: string } | null;
    readonly taskName: string | null;
    readonly status: string | null;
    readonly roleName: string | null;
}

export interface HistoryPageView {
    readonly tasks: readonly (Task & { readonly member: Member | null })[];
    readonly page: number;
    readonly totalPages: number;
    readonly total: number;
}

export const noHistory = () => ({ content: say('history.empty'), components: [] });

const STATUS_ICONS = {
    COMPLETED: 'history.iconCompleted',
    PENDING: 'history.iconPending',
    LATE: 'history.iconLate',
    EXCUSED: 'history.iconOther',
} as const satisfies Record<TaskStatus, string>;

const filterLine = ({ targetUser, taskName, status, roleName }: HistoryFilterView): string =>
    [
        targetUser ? say('history.byUser', { value: targetUser.username }) : '',
        taskName ? say('history.byTask', { value: taskName }) : '',
        status ? say('history.byStatus', { value: status }) : '',
        roleName ? say('history.byRole', { value: roleName }) : '',
    ]
        .filter(Boolean)
        .join(' | ');

const historyField = (task: HistoryPageView['tasks'][number]) => {
    const icon = say(STATUS_ICONS[task.status]);
    let value = say('history.details', {
        username: task.member?.username || say('history.unknownUser'),
        role: task.roleName,
        type: task.taskType,
        status: task.hasExtended ? `${task.status} ${say('task.extended')}` : task.status,
        assigned: new Date(task.assignedAt).toLocaleString(),
        deadline: dueAt(task.deadline, 'F'),
    });
    if (task.description) value += `\n${say('task.description', { description: task.description })}`;
    return { name: `${icon} ${taskTitle(task)}`, value: clip(value, FIELD_LIMIT), inline: false };
};

export const historyEmbed = (filters: HistoryFilterView, { tasks, page, totalPages, total }: HistoryPageView) => {
    const embed = new EmbedBuilder()
        .setTitle(say('history.title'))
        .setColor(0x39c5bb)
        .setFooter({
            text: say('history.footer', { page: page + 1, pages: totalPages, total }),
        })
        .setTimestamp();
    const description = filterLine(filters);
    if (description) embed.setDescription(description);
    for (const task of tasks) embed.addFields(historyField(task));
    return embed;
};

export interface PagerState {
    readonly previousDisabled?: boolean;
    readonly nextDisabled?: boolean;
}

const pagerButton = (customId: string, label: string, disabled: boolean | undefined) => {
    const button = new ButtonBuilder().setCustomId(customId).setLabel(label).setStyle(ButtonStyle.Primary);
    return disabled === undefined ? button : button.setDisabled(disabled);
};

export const pagerRow = ({ previousDisabled, nextDisabled }: PagerState, prefix = 'history') =>
    new ActionRowBuilder<ButtonBuilder>().addComponents(
        pagerButton(`${prefix}_first`, say('list.first'), previousDisabled),
        pagerButton(`${prefix}_prev`, say('list.previous'), previousDisabled),
        pagerButton(`${prefix}_next`, say('list.next'), nextDisabled),
        pagerButton(`${prefix}_last`, say('list.last'), nextDisabled),
    );
