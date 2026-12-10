import { bulkAssignSessionService } from '../../Services/index.ts';
import { assignTo, type AssignOptions } from '../commands/assignTo.ts';
import { directMessage, logAction } from '../notifier.ts';
import type { DirectUser, PeoplePickInteraction } from '../ports.ts';
import {
    ASSIGN_REFUSALS,
    BULK_EXPIRED,
    BULK_NONE_PICKED,
    BULK_NOT_YOURS,
    type BulkFailure,
    bulkAssignedDm,
    bulkAssignedLog,
    bulkResult,
} from '../views/assignment.ts';
import { refusalFor } from '../views/refusals.ts';

export const BULK_ASSIGN_PREFIX = 'bulkassign_select_';

export const rememberBulkAssign = (authorId: string, request: AssignOptions): Promise<string> =>
    bulkAssignSessionService.open(authorId, request);

const assignEach = async (interaction: PeoplePickInteraction, request: AssignOptions) => {
    const assigned: DirectUser[] = [];
    const failures: BulkFailure[] = [];
    const undelivered: string[] = [];
    for (const [, user] of interaction.users) {
        try {
            await assignTo(interaction.guild, user, request, `discord:${interaction.id}:${user.id}`);
        } catch (error) {
            failures.push({ userId: user.id, reason: refusalFor(error, ASSIGN_REFUSALS).content });
            continue;
        }
        assigned.push(user);
        if (!(await directMessage(user, bulkAssignedDm(request)))) undelivered.push(user.id);
    }
    return { assigned, failures, undelivered };
};

const pickRefusal = (interaction: PeoplePickInteraction, authorId: string) => {
    if (interaction.user.id !== authorId) return BULK_NOT_YOURS;
    return interaction.users.size === 0 ? BULK_NONE_PICKED : null;
};

export const handleBulkAssignPick = async (interaction: PeoplePickInteraction) => {
    await interaction.deferUpdate();
    const operationId = interaction.customId.replace(BULK_ASSIGN_PREFIX, '');
    const open = await bulkAssignSessionService.find(operationId);
    if (!open) return interaction.editReply(BULK_EXPIRED);
    const refusal = pickRefusal(interaction, open.authorId);
    if (refusal) return interaction.editReply(refusal);
    const pending = await bulkAssignSessionService.take(operationId, open.authorId);
    if (!pending) return interaction.editReply(BULK_EXPIRED);

    const { assigned, failures, undelivered } = await assignEach(interaction, pending.request);
    if (assigned.length > 0) {
        const ids = assigned.map(({ id }) => id);
        await logAction(interaction.guild, bulkAssignedLog(pending.request, ids), interaction.user);
    }
    await interaction.editReply(bulkResult(assigned.length, failures, undelivered));
    return undefined;
};
