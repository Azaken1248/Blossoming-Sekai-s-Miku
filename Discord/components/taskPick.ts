import { submissionService } from '../../Services/index.ts';
import type { SubmissionOutcome } from '../../Services/submissionService.ts';
import { EPHEMERAL, noteOverride, turnAway } from '../guard.ts';
import type { TaskPickInteraction } from '../ports.ts';
import { type Asked, sendCard } from '../requestCards.ts';
import { refusalFor } from '../views/refusals.ts';
import { picksSubmitted, SUBMIT_REFUSALS, submissionReview } from '../views/submission.ts';

export const TASK_PICK_PREFIX = 'submit_select_';

type Sent = Asked | 'refused';

const submitPicked = async (interaction: TaskPickInteraction, discordId: string, taskId: string): Promise<Sent> => {
    let outcome;
    try {
        outcome = (await submissionService.request({
            discordId,
            requestedBy: interaction.user.id,
            taskId,
            channelId: interaction.channelId,
        })) as Extract<SubmissionOutcome, { kind: 'request' }>;
    } catch (error) {
        refusalFor(error, SUBMIT_REFUSALS);
        return 'refused';
    }
    return sendCard(interaction.guild, outcome, submissionReview(discordId, outcome.task, outcome.request.id));
};

export const handleTaskPick = async (interaction: TaskPickInteraction) => {
    const [, , targetUserId = ''] = interaction.customId.split('_');
    const away = await turnAway(interaction, 'submit', targetUserId);
    if (away) return interaction.reply({ ...away, flags: EPHEMERAL });

    await interaction.deferUpdate();
    await noteOverride(interaction, 'submit', targetUserId);
    const results: Sent[] = [];
    for (const taskId of interaction.values) results.push(await submitPicked(interaction, targetUserId, taskId));
    const count = (kind: Sent) => results.filter((result) => result === kind).length;
    return interaction.editReply(picksSubmitted(count('sent'), count('unreachable'), count('waiting')));
};
