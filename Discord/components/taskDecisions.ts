import { currentLimits } from '../../Config/guildSettings.ts';
import { logger } from '../../Runtime/logger.ts';
import type { AskedApproval } from '../../Services/approvalService.ts';
import { approvalService, requestCardService } from '../../Services/index.ts';
import type { TaskRequest } from '../../Services/requestCardService.ts';
import { DAY } from '../../Utils/domain/durations.ts';
import { DomainError } from '../../Utils/domain/errors.ts';
import { ConfigError } from '../../Utils/domain/extensions.ts';
import type { HiatusDecision } from '../../Utils/domain/model.ts';
import type { TaskRequestKind } from '../../Utils/domain/requests.ts';
import type { ApprovalAction } from '../../Utils/permissions.ts';
import type { ApprovalAccess } from '../guard.ts';
import { notify, notifyLog } from '../notifier.ts';
import type { ButtonInteraction } from '../ports.ts';
import * as view from '../views/approvals.ts';

export type Refusal = Record<string, unknown> | undefined;
type TaskAction = Exclude<ApprovalAction, 'hiatus'>;

const KIND_OF: Record<TaskAction, TaskRequestKind> = { submit: 'submission', extension: 'extension' };

export const closeWith = (interaction: ButtonInteraction, kind: view.Decidable, decision: HiatusDecision) =>
    interaction.editReply(view.closed(interaction.message, view.decided(kind, decision, interaction.user.id)));

const approveSubmission = async (interaction: ButtonInteraction, asked: AskedApproval): Promise<void> => {
    const { task } = asked;
    const approved = await approvalService.approveSubmission(asked, interaction.user.id);
    await closeWith(interaction, 'submission', 'approve');
    await notify(interaction.guild, task.submissionChannelId, view.submissionApproved(task));
    await notifyLog(interaction.guild, view.submissionApprovedLog(task, approved, currentLimits().strikes));
    logger.info({ event: 'button.done', outcome: 'submission.approved', taskId: task.id, strikes: approved.strikes });
};

const approveExtension = async (interaction: ButtonInteraction, asked: AskedApproval): Promise<void> => {
    const { task } = asked;
    const approved = await approvalService.approveExtension(asked, interaction.user.id);
    const ts = String(Math.round(approved.deadline.getTime() / 1000));
    await closeWith(interaction, 'extension', 'approve');
    await notify(interaction.guild, task.submissionChannelId, view.extensionApproved(task, ts));
    await notifyLog(interaction.guild, view.extensionApprovedLog(task, ts));
    logger.info({
        event: 'button.done',
        outcome: 'extension.approved',
        taskId: task.id,
        extensionDays: approved.extensionMs / DAY,
        deadline: approved.deadline.toISOString(),
    });
};

const denyTask = async (interaction: ButtonInteraction, kind: TaskRequestKind, asked: AskedApproval): Promise<void> => {
    const { task } = asked;
    const { newDeadline } = await approvalService.deny(kind, asked, interaction.user.id);
    await closeWith(interaction, kind, 'deny');
    await notify(interaction.guild, task.submissionChannelId, view.taskDenied(kind, task, newDeadline));
    logger.info({ event: 'button.done', outcome: `${kind}.denied`, taskId: task.id });
};

const closeUnanswered = async (
    interaction: ButtonInteraction,
    request: TaskRequest | null,
    content: string,
): Promise<Refusal> => {
    if (request) await requestCardService.close(request);
    return view.closed(interaction.message, content);
};

const alreadySettled = (interaction: ButtonInteraction, request: TaskRequest): Refusal => {
    logger.info({ event: 'button.duplicate', requestId: request.id, taskId: request.taskId });
    return view.closed(interaction.message, view.settled(request));
};

const refusalText = (error: unknown): string | undefined => {
    if (error instanceof ConfigError) {
        logger.error({ event: 'button.config_error', err: error });
        return view.configProblem(error.message);
    }
    if (!(error instanceof DomainError)) return undefined;
    const { code } = error as DomainError;
    logger.info({ event: 'button.refused', code });
    return view.taskRefusal(code);
};

const refused = async (
    interaction: ButtonInteraction,
    kind: TaskRequestKind,
    { request }: AskedApproval,
    error: unknown,
): Promise<Refusal> => {
    if (request && error instanceof DomainError && error.code === 'REQUEST_DECIDED') {
        const now = await approvalService.find(kind, request.id);
        return alreadySettled(interaction, now.request ?? request);
    }
    const text = refusalText(error);
    if (text === undefined) throw error;
    return closeUnanswered(interaction, request, text);
};

export const decideTask = async (
    interaction: ButtonInteraction,
    action: TaskAction,
    decision: HiatusDecision,
    id: string | undefined,
    access: ApprovalAccess,
): Promise<Refusal> => {
    const kind = KIND_OF[action];
    const { task, request } = id === undefined ? { task: null, request: null } : await approvalService.find(kind, id);
    if (request && request.status !== 'pending') return alreadySettled(interaction, request);
    if (!task) {
        logger.info({ event: 'button.task_missing', id });
        return closeUnanswered(interaction, request, view.taskNotFound());
    }
    logger.debug({ event: 'button.task_found', taskId: task.id, memberId: task.discordUserId });
    await access.vouch(action, task.discordUserId);
    const asked = { task, request };
    try {
        if (decision === 'deny') await denyTask(interaction, kind, asked);
        else if (kind === 'submission') await approveSubmission(interaction, asked);
        else await approveExtension(interaction, asked);
    } catch (error) {
        return refused(interaction, kind, asked, error);
    }
    return undefined;
};
