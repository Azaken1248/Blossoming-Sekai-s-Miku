import { currentLimits } from '../../Config/guildSettings.ts';
import { logger } from '../../Runtime/logger.ts';
import { reportError } from '../../Runtime/report.ts';
import { withContext } from '../../Runtime/context.ts';
import { hiatusService } from '../../Services/index.ts';
import { isExpired } from '../../Utils/domain/requests.ts';
import { DomainError } from '../../Utils/domain/errors.ts';
import { isObjectIdText } from '../../Utils/domain/ids.ts';
import type { HiatusDecision } from '../../Utils/domain/model.ts';
import { type ApprovalAction, isApprovalAction } from '../../Utils/permissions.ts';
import { type ApprovalAccess, approvalAccess, EPHEMERAL } from '../guard.ts';
import { notify, notifyLog } from '../notifier.ts';
import type { ButtonInteraction } from '../ports.ts';
import { reportComponentFailure } from '../privateReplies.ts';
import * as view from '../views/approvals.ts';
import { requestChannelOf } from '../views/hiatus.ts';
import { HIATUS_DECISION_DENIAL, taskDecisionDenial } from '../views/permissions.ts';
import { closeWith, decideTask, type Refusal } from './taskDecisions.ts';

export const ownsButton = (customId: string): boolean => {
    const [action = ''] = customId.split('_');
    return isApprovalAction(action);
};

const isDecision = (type: string): type is HiatusDecision => type === 'approve' || type === 'deny';

const announceHiatus = async (
    interaction: ButtonInteraction,
    decision: HiatusDecision,
    userId: string,
    channelId: string | null | undefined,
    pausedCount: number,
): Promise<void> => {
    if (decision === 'approve') {
        await closeWith(interaction, view.HIATUS_APPROVED);
        await notify(interaction.guild, channelId, view.hiatusApproved(userId));
        await notifyLog(interaction.guild, view.hiatusApprovedLog(userId, pausedCount));
        logger.info({ event: 'button.done', outcome: 'hiatus.approved', memberId: userId, pausedCount });
    } else {
        await closeWith(interaction, view.HIATUS_DENIED);
        await notify(interaction.guild, channelId, view.hiatusDenied(userId));
        logger.info({ event: 'button.done', outcome: 'hiatus.denied', memberId: userId });
    }
};

const decideStoredHiatus = async (
    interaction: ButtonInteraction,
    decision: HiatusDecision,
    requestId: string,
    access: ApprovalAccess,
): Promise<Refusal> => {
    const found = await hiatusService.findRequest(requestId);
    if (!found) return view.closed(interaction.message, view.HIATUS_REQUEST_GONE);
    await access.vouch('hiatus', found.discordId);
    let decided;
    try {
        decided = await hiatusService.decide(requestId, decision, interaction.user.id);
    } catch (error) {
        if (!(error instanceof DomainError && error.code === 'HIATUS_REQUEST_DECIDED')) throw error;
        logger.info({ event: 'button.duplicate', requestId });
        return view.closed(interaction.message, view.HIATUS_ALREADY_DECIDED);
    }
    await announceHiatus(interaction, decision, found.discordId, found.channelId, decided.pausedCount);
    return undefined;
};

const decideFooterHiatus = async (
    interaction: ButtonInteraction,
    decision: HiatusDecision,
    userId: string,
    access: ApprovalAccess,
): Promise<Refusal> => {
    const channelId = requestChannelOf(interaction.message.embeds[0]?.footer?.text);
    await access.vouch('hiatus', userId);
    let pausedCount = 0;
    if (decision === 'approve') ({ pausedCount } = await hiatusService.start(userId));
    else await hiatusService.deny(userId);
    await announceHiatus(interaction, decision, userId, channelId, pausedCount);
    return undefined;
};

const denial = (action: ApprovalAction, type: string) =>
    action === 'hiatus' ? HIATUS_DECISION_DENIAL : taskDecisionDenial(action, type === 'deny' ? 'deny' : 'approve');

const expire = async (interaction: ButtonInteraction, lifetimeMs: number): Promise<void> => {
    logger.info({ event: 'button.expired', postedAt: new Date(interaction.message.createdTimestamp).toISOString() });
    await interaction.reply({ ...view.buttonExpired(lifetimeMs), flags: EPHEMERAL });
    await interaction.message.edit({ components: [] }).catch((err: unknown) => {
        logger.warn({ event: 'button.strip_failed', err });
    });
};

const decide = async (interaction: ButtonInteraction, [action = '', type = '', id]: string[]): Promise<Refusal> => {
    if (!isApprovalAction(action)) return undefined;
    const { requestLifetimeMs } = currentLimits();
    if (isExpired(new Date(interaction.message.createdTimestamp), new Date(), requestLifetimeMs)) {
        await expire(interaction, requestLifetimeMs);
        return undefined;
    }
    const access = await approvalAccess(interaction);
    if (!access.allows(action)) {
        logger.info({ event: 'button.denied', action, decision: type });
        await interaction.reply({ ...denial(action, type), flags: EPHEMERAL });
        return undefined;
    }
    await interaction.deferUpdate();
    if (!isDecision(type)) return undefined;
    if (action !== 'hiatus') return decideTask(interaction, action, type, id, access);
    if (id === undefined) return view.closed(interaction.message, view.HIATUS_REQUEST_GONE);
    return isObjectIdText(id)
        ? decideStoredHiatus(interaction, type, id, access)
        : decideFooterHiatus(interaction, type, id, access);
};

const handle = async (interaction: ButtonInteraction): Promise<unknown> => {
    logger.info({ event: 'button.received' });
    let refusal: Refusal;
    try {
        refusal = await decide(interaction, interaction.customId.split('_'));
    } catch (err) {
        logger.error({ event: 'button.failed', err });
        reportError(err, { event: 'button.failed' });
        await reportComponentFailure(interaction);
        return undefined;
    }
    return refusal ? interaction.editReply(refusal) : undefined;
};

export const handleApprovalButton = (interaction: ButtonInteraction): Promise<unknown> =>
    withContext({ customId: interaction.customId }, () => handle(interaction));
