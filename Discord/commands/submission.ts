import { currentLimits } from '../../Config/guildSettings.ts';
import { extensionService, submissionService } from '../../Services/index.ts';
import { cleanText, TEXT_LIMITS } from '../../Utils/domain/text.ts';
import { logger } from '../../Runtime/logger.ts';
import { guarded } from '../guard.ts';
import type { CommandInteraction } from '../ports.ts';
import { sendCard } from '../requestCards.ts';
import { extensionRefusals, extensionRequested, extensionReview, extensionWaiting } from '../views/extension.ts';
import { approvalUnreachable, isDomainError, refusalFor } from '../views/refusals.ts';
import { SUBMIT_REFUSALS, submissionReview, submissionWaiting, submitted, taskPicker } from '../views/submission.ts';

const targetOf = (interaction: CommandInteraction) => interaction.options.getUser('user') || interaction.user;

const submit = async (interaction: CommandInteraction, discordId: string) => {
    const taskName = interaction.options.getString('task') || '';
    let outcome;
    try {
        outcome = await submissionService.request({
            discordId,
            requestedBy: interaction.user.id,
            taskName,
            channelId: interaction.channelId,
        });
    } catch (error) {
        return refusalFor(error, SUBMIT_REFUSALS);
    }
    if (outcome.kind === 'choose') return taskPicker(discordId, outcome.tasks);
    const { task, request } = outcome;
    const asked = await sendCard(interaction.guild, outcome, submissionReview(discordId, task, request.id));
    if (asked === 'unreachable') return approvalUnreachable();
    return asked === 'waiting' ? submissionWaiting(task) : submitted(task);
};

export const handleSubmit = (interaction: CommandInteraction) => {
    const target = targetOf(interaction);
    return guarded(interaction, 'submit', () => submit(interaction, target.id), target.id);
};

const requestExtension = async (interaction: CommandInteraction, discordId: string) => {
    const taskName = interaction.options.getString('task') || '';
    const reason = cleanText(interaction.options.getString('reason') || '', TEXT_LIMITS.reason);
    let outcome;
    try {
        outcome = await extensionService.request({
            discordId,
            requestedBy: interaction.user.id,
            taskName,
            reason,
            channelId: interaction.channelId,
        });
    } catch (error) {
        if (isDomainError(error, 'CONFIG_MISSING_ROLE')) {
            logger.error({ event: 'extension.config_error', err: error });
        }
        return refusalFor(error, extensionRefusals(currentLimits().extensionsPerTask));
    }
    const asked = await sendCard(interaction.guild, outcome, extensionReview(discordId, outcome, reason));
    if (asked === 'unreachable') return approvalUnreachable();
    return asked === 'waiting' ? extensionWaiting(outcome.task) : extensionRequested(outcome.task);
};

export const handleExtension = (interaction: CommandInteraction) => {
    const target = targetOf(interaction);
    return guarded(interaction, 'extension', () => requestExtension(interaction, target.id), target.id);
};
