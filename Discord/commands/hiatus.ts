import { hiatusService } from '../../Services/index.ts';
import { cleanText, TEXT_LIMITS } from '../../Utils/domain/text.ts';
import { guarded } from '../guard.ts';
import { logAction, notify, postForApproval } from '../notifier.ts';
import type { CommandInteraction, UserPort } from '../ports.ts';
import * as view from '../views/hiatus.ts';
import { approvalUnreachable, refusalFor } from '../views/refusals.ts';

const grant = async (interaction: CommandInteraction, target: UserPort, reason: string) => {
    const { pausedCount } = await hiatusService.start(target.id, reason);
    await logAction(interaction.guild, view.grantedLog(target.id, interaction.user.id, pausedCount), interaction.user);
    await notify(interaction.guild, interaction.channelId, view.grantedNotice(target.id));
    return view.granted(target.id, pausedCount);
};

const askForHiatus = async (interaction: CommandInteraction, reason: string) => {
    const request = await hiatusService.request({
        discordId: interaction.user.id,
        reason,
        channelId: interaction.channelId,
    });
    if (await postForApproval(interaction.guild, view.hiatusReview(interaction.user, reason, request.id))) {
        return view.requested();
    }
    await hiatusService.withdraw(request.id);
    return approvalUnreachable();
};

const hiatus = async (interaction: CommandInteraction, target: UserPort) => {
    const reason = cleanText(interaction.options.getString('reason'), TEXT_LIMITS.reason);
    if (!reason) return view.reasonMissing();
    return target.id === interaction.user.id ? askForHiatus(interaction, reason) : grant(interaction, target, reason);
};

export const handleHiatus = (interaction: CommandInteraction) => {
    const target = interaction.options.getUser('user') || interaction.user;
    return guarded(interaction, 'hiatus', () => hiatus(interaction, target), target.id);
};

const endHiatus = async (interaction: CommandInteraction, target: UserPort) => {
    let ended;
    try {
        ended = await hiatusService.end(target.id);
    } catch (error) {
        return refusalFor(error, view.endRefusals(target.id));
    }
    const { restored, skipped } = ended;
    await logAction(interaction.guild, view.endedLog(target.id, restored.length, skipped.length), interaction.user);
    return view.ended(target.id, restored.length, skipped);
};

export const handleEndHiatus = (interaction: CommandInteraction) => {
    const target = interaction.options.getUser('user') || interaction.user;
    return guarded(interaction, 'endhiatus', () => endHiatus(interaction, target), target.id);
};
