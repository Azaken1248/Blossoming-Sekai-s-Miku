import { MINUTE } from './durations.ts';

const CARD_POSTING_MS = MINUTE;

export const TASK_REQUEST_KINDS = ['submission', 'extension'] as const;
export type TaskRequestKind = (typeof TASK_REQUEST_KINDS)[number];

export const REQUEST_KINDS = [...TASK_REQUEST_KINDS, 'hiatus'] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];

export const STORED_REQUEST_STATUSES = ['pending', 'approved', 'denied', 'expired', 'closed'] as const;
export type StoredRequestStatus = (typeof STORED_REQUEST_STATUSES)[number];

export type RequestState = 'open' | 'approved' | 'denied' | 'expired' | 'closed';

export const isBeingPosted = (requestedAt: Date, now: Date): boolean =>
    now.getTime() - requestedAt.getTime() < CARD_POSTING_MS;

export interface RequestFacts {
    readonly status: StoredRequestStatus;
    readonly requestedAt: Date;
    readonly taskOpen: boolean;
}

export const isExpired = (requestedAt: Date, now: Date, lifetimeMs: number): boolean =>
    now.getTime() - requestedAt.getTime() > lifetimeMs;

export const requestState = (
    { status, requestedAt, taskOpen }: RequestFacts,
    now: Date,
    lifetimeMs: number,
): RequestState => {
    if (status !== 'pending') return status;
    if (isExpired(requestedAt, now, lifetimeMs)) return 'expired';
    return taskOpen ? 'open' : 'closed';
};
