import { assignmentService } from '../../Services/index.ts';
import { cleanText, TEXT_LIMITS } from '../../Utils/domain/text.ts';
import { EPHEMERAL, guarded, noteOverride, turnAway } from '../guard.ts';
import { logAction } from '../notifier.ts';
import type { CommandInteraction } from '../ports.ts';
import { closeCards } from '../requestCards.ts';
import { rememberBulkAssign } from '../components/bulkAssign.ts';
import { type AssignOptions, assignTo } from './assignTo.ts';
import {
    ASSIGN_REFUSALS,
    assigned,
    assignedLog,
    bulkPicker,
    removeRefusals,
    removed,
    removedLog,
} from '../views/assignment.ts';
import { taskRemoved } from '../views/approvals.ts';
import { refusalFor } from '../views/refusals.ts';

const assignOptions = ({ options }: CommandInteraction): AssignOptions => ({
    taskType: options.getString('task', true),
    roleName: options.getString('role', true),
    taskName: cleanText(options.getString('name') || '', TEXT_LIMITS.taskName),
    description: cleanText(options.getString('description') || '', TEXT_LIMITS.description),
    durationDays: options.getInteger('duration_days'),
    extensionDays: options.getInteger('extension_days'),
});

const assign = async (interaction: CommandInteraction) => {
    const target = interaction.options.getUser('user', true);
    let task;
    try {
        task = await assignTo(interaction.guild, target, assignOptions(interaction), `discord:${interaction.id}`);
    } catch (error) {
        return refusalFor(error, ASSIGN_REFUSALS);
    }
    await logAction(interaction.guild, assignedLog(task, target.id), interaction.user);
    return assigned(task, target.id);
};

export const handleAssign = (interaction: CommandInteraction) =>
    guarded(interaction, 'assign', () => assign(interaction));

const removeTask = async (interaction: CommandInteraction) => {
    const target = interaction.options.getUser('user', true);
    let result;
    try {
        result = await assignmentService.remove(target.id, interaction.options.getString('task', true));
    } catch (error) {
        return refusalFor(error, removeRefusals(target.id));
    }
    const { title, closed } = result;
    await closeCards(interaction.guild, closed, taskRemoved(interaction.user.id));
    await logAction(interaction.guild, removedLog(title, target.id), interaction.user);
    return removed(title, target.id);
};

export const handleRemoveTask = (interaction: CommandInteraction) =>
    guarded(interaction, 'removetask', () => removeTask(interaction));

const bulkOptions = ({ options }: CommandInteraction): AssignOptions => ({
    roleName: options.getString('role', true),
    taskType: options.getString('task', true),
    taskName: cleanText(options.getString('name') || '', TEXT_LIMITS.taskName),
    description: cleanText(options.getString('description') || '', TEXT_LIMITS.description),
    durationDays: options.getInteger('duration_days') || null,
    extensionDays: options.getInteger('extension_days') || null,
});

export const handleBulkAssign = async (interaction: CommandInteraction) => {
    const away = await turnAway(interaction, 'bulkassign', interaction.user.id);
    if (away) return interaction.reply({ ...away, flags: EPHEMERAL });
    await noteOverride(interaction, 'bulkassign', interaction.user.id);
    const request = bulkOptions(interaction);
    await interaction.reply(bulkPicker(await rememberBulkAssign(interaction.user.id, request), request));
    return undefined;
};
