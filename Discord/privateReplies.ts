import { logger } from '../Runtime/logger.ts';
import type { CommandInteraction, ComponentInteraction, Payload } from './ports.ts';
import { COMMAND_FAILED, COMPONENT_FAILED } from './views/errors.ts';
import { EPHEMERAL, privately } from './views/private.ts';

export const isPrivate = (payload: Payload): payload is Record<string, unknown> =>
    typeof payload !== 'string' && payload['flags'] === EPHEMERAL;

export const answerPrivately = async (interaction: CommandInteraction, payload: Payload): Promise<void> => {
    await interaction.deleteReply().catch((err: unknown) => {
        logger.warn({ event: 'command.placeholder_kept', err });
    });
    await interaction.followUp(payload);
};

export const reportCommandFailure = async (interaction: CommandInteraction): Promise<void> => {
    const failed = privately(COMMAND_FAILED);
    try {
        if (interaction.deferred || interaction.replied) await answerPrivately(interaction, failed);
        else await interaction.reply(failed);
    } catch (replyError) {
        logger.error({ event: 'command.reply_failed', err: replyError });
    }
};

export const reportComponentFailure = async (interaction: ComponentInteraction): Promise<void> => {
    const failed = privately(COMPONENT_FAILED);
    try {
        if (interaction.deferred || interaction.replied) await interaction.followUp(failed);
        else await interaction.reply(failed);
    } catch (replyError) {
        logger.error({ event: 'component.reply_failed', err: replyError });
    }
};
