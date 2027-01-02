import type { AuditAction } from './audit.ts';

export const HISTORY_ACTIONS = {
    strikes: ['strike.added', 'strike.removed', 'strike.forgiven'],
    hiatus: ['hiatus.started', 'hiatus.denied', 'hiatus.ended'],
    tasks: [
        'task.assigned',
        'task.removed',
        'task.completed',
        'task.excused',
        'task.extended',
        'task.postponed',
        'submission.approved',
        'submission.denied',
        'submission.expired',
        'extension.approved',
        'extension.denied',
        'extension.expired',
    ],
    membership: ['member.onboarded', 'member.reactivated', 'member.deboarded', 'member.demoted'],
} as const satisfies Record<string, readonly AuditAction[]>;

export const HISTORY_TYPES = ['all', 'strikes', 'hiatus', 'tasks', 'membership'] as const;
export type HistoryType = (typeof HISTORY_TYPES)[number];

export const historyActions = (type: HistoryType): readonly AuditAction[] =>
    type === 'all' ? Object.values(HISTORY_ACTIONS).flat() : HISTORY_ACTIONS[type];
