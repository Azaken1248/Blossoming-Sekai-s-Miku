import { cleanText, TEXT_LIMITS } from './text.ts';

export type AuditActor =
    | { readonly kind: 'member'; readonly id: string }
    | { readonly kind: 'api'; readonly id: string; readonly name: string }
    | { readonly kind: 'system'; readonly name: 'scheduler' | 'cli' };

export const AUDIT_VIAS = ['slash', 'component', 'api', 'scheduler', 'cli'] as const;
export type AuditVia = (typeof AUDIT_VIAS)[number];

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
    | 'task.excused'
    | 'task.extended'
    | 'task.postponed'
    | 'submission.approved'
    | 'submission.denied'
    | 'submission.expired'
    | 'extension.approved'
    | 'extension.denied'
    | 'extension.expired'
    | 'hiatus.started'
    | 'hiatus.denied'
    | 'hiatus.ended'
    | 'admin.override'
    | 'apikey.created'
    | 'apikey.revoked';

export type AuditTarget =
    | { readonly discordId: string; readonly taskId?: string; readonly taskTitle?: string }
    | { readonly keyId: string; readonly keyName: string };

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
    if (context['cli']) return { actor: { kind: 'system', name: 'cli' }, via: 'cli' };
    if (context['requestId'] && context['keyId'] && context['keyName']) {
        return { actor: { kind: 'api', id: context['keyId'], name: context['keyName'] }, via: 'api' };
    }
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
