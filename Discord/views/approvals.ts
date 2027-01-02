import { say } from '../../Config/lines.ts';
import { taskTitle } from '../../Utils/domain/assignments.ts';
import type { SubmissionApproved } from '../../Services/approvalService.ts';
import type { TaskRequest } from '../../Services/requestCardService.ts';
import type { HiatusDecision, Task } from '../../Utils/domain/model.ts';
import type { TaskRequestKind } from '../../Utils/domain/requests.ts';
import { msToDays } from '../../Utils/domain/extensions.ts';
import { formatStrikes } from '../../Utils/domain/strikes.ts';
import { dueAt, mention } from './format.ts';

interface Embeds {
    readonly embeds: readonly unknown[];
}

export const closed = ({ embeds }: Embeds, content: string) => ({ content, embeds, components: [] });

export const taskNotFound = (): string => say('approval.taskGone');
export const hiatusAlreadyDecided = (): string => say('approval.hiatusDecided');
export const hiatusRequestGone = (): string => say('approval.hiatusGone');

export const buttonExpired = (lifetimeMs: number) => ({
    content: say('approval.expired', { days: msToDays(lifetimeMs) }),
});

const TASK_REFUSALS = {
    ALREADY_EXTENDED: 'approval.extensionsUsed',
    TASK_NOT_FOUND: 'approval.taskGone',
    TASK_CHANGED: 'approval.taskResolved',
    TASK_RESOLVED: 'approval.taskResolved',
    TASK_PAUSED: 'approval.taskPaused',
} as const;

const isTaskRefusal = (code: string): code is keyof typeof TASK_REFUSALS => Object.hasOwn(TASK_REFUSALS, code);

export const taskRefusal = (code: string): string | undefined =>
    isTaskRefusal(code) ? say(TASK_REFUSALS[code]) : undefined;

export const configProblem = (problem: string): string => say('error.settings', { problem });

const DECIDED = {
    submission: { approve: 'approval.submissionApproved', deny: 'approval.submissionDenied' },
    extension: { approve: 'approval.extensionApproved', deny: 'approval.extensionDenied' },
    hiatus: { approve: 'approval.hiatusApproved', deny: 'approval.hiatusDenied' },
} as const;

export type Decidable = keyof typeof DECIDED;

export const decided = (kind: Decidable, decision: HiatusDecision, deciderId: string): string =>
    say(DECIDED[kind][decision], { decider: mention(deciderId) });

export const settled = ({ kind, status, decidedBy }: TaskRequest): string =>
    decidedBy ? decided(kind, status === 'denied' ? 'deny' : 'approve', decidedBy) : say('approval.requestClosed');

export const taskRemoved = (removerId: string): string => say('approval.taskRemoved', { decider: mention(removerId) });
export const memberDeboarded = (deciderId: string): string =>
    say('approval.memberDeboarded', { decider: mention(deciderId) });

const about = (task: Task) => ({ member: mention(task.discordUserId), task: taskTitle(task) });

export const submissionApproved = (task: Task): string => say('submission.approved', about(task));

export const submissionApprovedLog = (task: Task, { strikes, forgiven }: SubmissionApproved, limit: number): string =>
    say(forgiven ? 'submission.approvedForgivenLog' : 'submission.approvedLog', {
        ...about(task),
        strikes: formatStrikes(strikes, limit),
    });

export const extensionApproved = (task: Task, ts: string): string =>
    say('extension.approved', { ...about(task), deadline: `<t:${ts}:F>` });

export const extensionApprovedLog = (task: Task, ts: string): string =>
    say('extension.approvedLog', { ...about(task), deadline: `<t:${ts}:F>` });

const withDeadline = (text: string, deadline: Date | null): string =>
    deadline
        ? `${text}\n${say('review.newDeadline', { deadline: dueAt(deadline, 'F'), remaining: dueAt(deadline, 'R') })}`
        : text;

export const taskDenied = (kind: TaskRequestKind, task: Task, newDeadline: Date | null): string =>
    withDeadline(say(kind === 'submission' ? 'submission.denied' : 'extension.denied', about(task)), newDeadline);

const UNANSWERED = {
    submission: { member: 'submission.unanswered', log: 'submission.unansweredLog' },
    extension: { member: 'extension.unanswered', log: 'extension.unansweredLog' },
} as const;

export const unansweredNotice = (kind: TaskRequestKind, task: Task, lifetimeMs: number): string =>
    withDeadline(
        say(UNANSWERED[kind].member, { ...about(task), days: msToDays(lifetimeMs) }),
        task.status === 'PENDING' ? task.deadline : null,
    );

export const unansweredLog = (kind: TaskRequestKind, task: Task, lifetimeMs: number): string =>
    say(UNANSWERED[kind].log, { ...about(task), days: msToDays(lifetimeMs) });

export const unansweredCard = (lifetimeMs: number): string =>
    say('approval.unanswered', { days: msToDays(lifetimeMs) });

export const hiatusApproved = (userId: string): string => say('hiatus.approved', { member: mention(userId) });

export const hiatusApprovedLog = (userId: string, pausedCount: number): string =>
    say('hiatus.approvedLog', { member: mention(userId), count: pausedCount });

export const hiatusDenied = (userId: string): string => say('hiatus.denied', { member: mention(userId) });
