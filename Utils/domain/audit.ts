import { cleanText, TEXT_LIMITS } from './text.ts';

export type AuditActor =
    | { readonly kind: 'member'; readonly id: string }
    | { readonly kind: 'api' }
    | { readonly kind: 'system'; readonly name: 'scheduler' };

export type AuditVia = 'slash' | 'component' | 'api' | 'scheduler';

export type AuditAction =
    | 'strike.added'
    | 'strike.removed'
    | 'strike.forgiven'
    | 'member.onboarded'
    | 'member.reactivated'
    | 'member.deboarded'
    | 'member.demoted'
    | 'task.assigned'
    | 'task.removed'
    | 'task.completed'
    | 'task.extended'
    | 'submission.approved'
    | 'submission.denied'
    | 'extension.approved'
    | 'extension.denied'
    | 'hiatus.started'
    | 'hiatus.denied'
    | 'hiatus.ended'
    | 'admin.override';

export interface AuditTarget {
    readonly discordId: string;
    readonly taskId?: string;
    readonly taskTitle?: string;
}

export interface AuditEntry {
    readonly action: AuditAction;
    readonly target: AuditTarget;
    readonly reason?: string | null | undefined;
    readonly change?: Readonly<Record<string, unknown>>;
}

export type Note = (entry: AuditEntry) => void;

export interface AuditTrail {
    readonly within: <Result>(work: (note: Note) => Promise<Result>) => Promise<Result>;
}

export class AuditActorMissing extends Error {
    override readonly name = 'AuditActorMissing';

    constructor() {
        super('A privileged change was made with no actor in context');
    }
}

type Context = Readonly<Record<string, string | undefined>>;

export const actorFrom = (context: Context): { readonly actor: AuditActor; readonly via: AuditVia } => {
    if (context['userId']) {
        return { actor: { kind: 'member', id: context['userId'] }, via: context['customId'] ? 'component' : 'slash' };
    }
    if (context['runId']) return { actor: { kind: 'system', name: 'scheduler' }, via: 'scheduler' };
    if (context['requestId']) return { actor: { kind: 'api' }, via: 'api' };
    throw new AuditActorMissing();
};

export const auditReason = (reason: string | null | undefined): string | undefined =>
    cleanText(reason ?? '', TEXT_LIMITS.reason) || undefined;

export const strikeChange = (from: number, to: number | null) =>
    to === null || to === from ? null : { strikes: { from, to } };

export const taskTarget = (task: {
    readonly id: string;
    readonly discordUserId: string;
    readonly taskName: string;
    readonly taskType: string;
}): AuditTarget => ({
    discordId: task.discordUserId,
    taskId: task.id,
    taskTitle: task.taskName || task.taskType,
});
