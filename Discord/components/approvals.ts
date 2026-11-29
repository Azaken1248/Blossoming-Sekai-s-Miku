import { logger } from '../../Runtime/logger.ts';
import { reportError } from '../../Runtime/report.ts';
import { withContext } from '../../Runtime/context.ts';
import { approvalService, hiatusService } from '../../Services/index.ts';
import { DAY } from '../../Utils/domain/durations.ts';
import { DomainError } from '../../Utils/domain/errors.ts';
import { ConfigError } from '../../Utils/domain/extensions.ts';
import type { Task } from '../../Utils/domain/model.ts';
import { isApprovalAction } from '../../Utils/permissions.ts';
import { type Allows, approvalAccess } from '../guard.ts';
import { notify, notifyLog } from '../notifier.ts';
import type { ButtonInteraction } from '../ports.ts';
import * as view from '../views/approvals.ts';
import { COMPONENT_FAILED } from '../views/errors.ts';
import { requestChannelOf } from '../views/hiatus.ts';
import { HIATUS_DECISION_DENIAL, taskDecisionDenial } from '../views/permissions.ts';

type Refusal = Record<string, unknown> | undefined;

export const ownsButton = (customId: string): boolean => {
    const [action = ''] = customId.split('_');
    return isApprovalAction(action);
};

const closeWith = (interaction: ButtonInteraction, outcome: string) =>
    interaction.editReply(view.closed(interaction.message, view.decidedBy(outcome, interaction.user.id)));

const approveSubmission = async (interaction: ButtonInteraction, task: Task, allows: Allows): Promise<Refusal> => {
    if (!(await allows('submit', task.discordUserId))) {
        logger.info({ event: 'button.denied', action: 'submit', decision: 'approve' });
        return taskDecisionDenial('submit', 'approve');
    }
    let strikes;
    try {
        ({ strikes } = await approvalService.approveSubmission(task));
    } catch (error) {
        if (!(error instanceof DomainError && error.code === 'TASK_RESOLVED')) throw error;
        logger.info({ event: 'button.duplicate', taskId: task.id });
        return view.closed(interaction.message, view.ALREADY_RESOLVED);
    }
    await closeWith(interaction, view.SUBMISSION_APPROVED);
    notify(interaction.guild, task.submissionChannelId, view.submissionApproved(task));
    notifyLog(interaction.guild, view.submissionApprovedLog(task, strikes));
    logger.info({ event: 'button.done', outcome: 'submission.approved', taskId: task.id, strikes });
    return undefined;
};

const extensionRefusal = (interaction: ButtonInteraction, error: unknown): Refusal => {
    if (error instanceof ConfigError) {
        logger.error({ event: 'button.config_error', err: error });
        return view.closed(interaction.message, view.configProblem(error.message));
    }
    const code = error instanceof DomainError ? (error as DomainError).code : undefined;
    const reason = code === undefined ? undefined : view.EXTENSION_REFUSALS[code];
    if (!reason) throw error;
    logger.info({ event: 'button.refused', code });
    return view.closed(interaction.message, reason);
};

const approveExtension = async (interaction: ButtonInteraction, task: Task, allows: Allows): Promise<Refusal> => {
    if (!(await allows('extension', task.discordUserId))) {
        logger.info({ event: 'button.denied', action: 'extension', decision: 'approve' });
        return taskDecisionDenial('extension', 'approve');
    }
    let approved;
    try {
        approved = await approvalService.approveExtension(task);
    } catch (error) {
        return extensionRefusal(interaction, error);
    }
    const ts = String(Math.round(approved.deadline.getTime() / 1000));
    await closeWith(interaction, view.EXTENSION_APPROVED);
    notify(interaction.guild, task.submissionChannelId, view.extensionApproved(task, ts));
    notifyLog(interaction.guild, view.extensionApprovedLog(task, ts));
    logger.info({
        event: 'button.done',
        outcome: 'extension.approved',
        taskId: task.id,
        extensionDays: approved.extensionMs / DAY,
        deadline: approved.deadline.toISOString(),
    });
    return undefined;
};

const denyTask = async (
    interaction: ButtonInteraction,
    action: 'submit' | 'extension',
    task: Task,
    allows: Allows,
): Promise<Refusal> => {
    if (!(await allows(action, task.discordUserId))) {
        logger.info({ event: 'button.denied', action, decision: 'deny' });
        return taskDecisionDenial(action, 'deny');
    }
    await (action === 'submit' ? approvalService.denySubmission(task) : approvalService.denyExtension(task));
    await closeWith(interaction, view.deniedOutcome(action));
    notify(interaction.guild, task.submissionChannelId, view.taskDenied(action, task));
    logger.info({ event: 'button.done', outcome: `${action}.denied`, taskId: task.id });
    return undefined;
};

const decideTask = async (interaction: ButtonInteraction, [action, type, taskId]: string[], allows: Allows) => {
    const task = taskId === undefined ? null : await approvalService.find(taskId);
    if (!task) {
        logger.info({ event: 'button.task_missing', taskId });
        return view.TASK_NOT_FOUND;
    }
    logger.debug({ event: 'button.task_found', taskId: task.id, memberId: task.discordUserId });
    const taskAction = action === 'submit' ? 'submit' : 'extension';
    if (type === 'approve') {
        return taskAction === 'submit'
            ? approveSubmission(interaction, task, allows)
            : approveExtension(interaction, task, allows);
    }
    return type === 'deny' ? denyTask(interaction, taskAction, task, allows) : undefined;
};

const approveHiatus = async (interaction: ButtonInteraction, userId: string, channelId: string | undefined) => {
    const { pausedCount } = await hiatusService.start(userId);
    await closeWith(interaction, view.HIATUS_APPROVED);
    notify(interaction.guild, channelId, view.hiatusApproved(userId));
    notifyLog(interaction.guild, view.hiatusApprovedLog(userId, pausedCount));
    logger.info({ event: 'button.done', outcome: 'hiatus.approved', memberId: userId, pausedCount });
};

const denyHiatus = async (interaction: ButtonInteraction, userId: string, channelId: string | undefined) => {
    await hiatusService.deny(userId);
    await closeWith(interaction, view.HIATUS_DENIED);
    notify(interaction.guild, channelId, view.hiatusDenied(userId));
    logger.info({ event: 'button.done', outcome: 'hiatus.denied', memberId: userId });
};

const decideHiatus = async (interaction: ButtonInteraction, [, type, userId = '']: string[], allows: Allows) => {
    const channelId = requestChannelOf(interaction.message.embeds[0]?.footer?.text);
    if (!(await allows('hiatus', userId))) {
        logger.info({ event: 'button.denied', action: 'hiatus', decision: type });
        return HIATUS_DECISION_DENIAL;
    }
    if (type === 'approve') await approveHiatus(interaction, userId, channelId);
    else if (type === 'deny') await denyHiatus(interaction, userId, channelId);
    return undefined;
};

const decide = async (interaction: ButtonInteraction, parts: string[]): Promise<Refusal> => {
    await interaction.deferUpdate();
    const allows = await approvalAccess(interaction);
    const [action] = parts;
    return action === 'hiatus' ? decideHiatus(interaction, parts, allows) : decideTask(interaction, parts, allows);
};

const handle = async (interaction: ButtonInteraction): Promise<unknown> => {
    logger.info({ event: 'button.received' });
    let refusal: Refusal;
    try {
        refusal = await decide(interaction, interaction.customId.split('_'));
    } catch (err) {
        logger.error({ event: 'button.failed', err });
        reportError(err, { event: 'button.failed' });
        if (!interaction.replied && !interaction.deferred) {
            void interaction.reply({ ...COMPONENT_FAILED, flags: 64 });
        } else if (interaction.deferred) {
            void interaction.editReply(COMPONENT_FAILED);
        }
        return undefined;
    }
    return refusal ? interaction.editReply(refusal) : undefined;
};

export const handleApprovalButton = (interaction: ButtonInteraction): Promise<unknown> =>
    withContext({ customId: interaction.customId }, () => handle(interaction));
