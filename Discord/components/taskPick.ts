import { submissionService } from '../../Services/index.ts';
import type { SubmissionOutcome } from '../../Services/submissionService.ts';
import { EPHEMERAL, noteOverride, turnAway } from '../guard.ts';
import { postForApproval } from '../notifier.ts';
import type { TaskPickInteraction } from '../ports.ts';
import { refusalFor } from '../views/refusals.ts';
import { picksSubmitted, SUBMIT_REFUSALS, submissionReview } from '../views/submission.ts';

export const TASK_PICK_PREFIX = 'submit_select_';

type Sent = 'sent' | 'refused' | 'unreachable';

const submitPicked = async (interaction: TaskPickInteraction, discordId: string, taskId: string): Promise<Sent> => {
    let task;
    try {
        const outcome = await submissionService.request({ discordId, taskId, channelId: interaction.channelId });
        ({ task } = outcome as Extract<SubmissionOutcome, { kind: 'request' }>);
    } catch (error) {
        refusalFor(error, SUBMIT_REFUSALS);
        return 'refused';
    }
    return (await postForApproval(interaction.guild, submissionReview(discordId, task))) ? 'sent' : 'unreachable';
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
    return interaction.editReply(picksSubmitted(count('sent'), count('unreachable')));
};
