import { extensionService, submissionService } from '../../Services/index.ts';
import { cleanText, TEXT_LIMITS } from '../../Utils/domain/text.ts';
import { logger } from '../../Runtime/logger.ts';
import { guarded } from '../guard.ts';
import { postForApproval } from '../notifier.ts';
import type { CommandInteraction } from '../ports.ts';
import { EXTENSION_REFUSALS, extensionRequested, extensionReview } from '../views/extension.ts';
import { APPROVAL_UNREACHABLE, isDomainError, refusalFor } from '../views/refusals.ts';
import { SUBMIT_REFUSALS, submissionReview, submitted, taskPicker } from '../views/submission.ts';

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
    const posted = await postForApproval(interaction.guild, submissionReview(discordId, outcome.task));
    if (posted) return submitted(outcome.task);
    await submissionService.withdraw(outcome);
    return APPROVAL_UNREACHABLE;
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
        return refusalFor(error, EXTENSION_REFUSALS);
    }
    const { task, extensionMs } = outcome;
    const posted = await postForApproval(interaction.guild, extensionReview(discordId, task, extensionMs, reason));
    if (posted) return extensionRequested(task);
    await extensionService.withdraw(outcome);
    return APPROVAL_UNREACHABLE;
};

export const handleExtension = (interaction: CommandInteraction) => {
    const target = targetOf(interaction);
    return guarded(interaction, 'extension', () => requestExtension(interaction, target.id), target.id);
};
