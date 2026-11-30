import { DAY } from './durations.ts';

export const APPROVAL_LIFETIME_MS = 14 * DAY;

export const TASK_REQUEST_KINDS = ['submission', 'extension'] as const;
export type TaskRequestKind = (typeof TASK_REQUEST_KINDS)[number];

export const REQUEST_KINDS = [...TASK_REQUEST_KINDS, 'hiatus'] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];

export const STORED_REQUEST_STATUSES = ['pending', 'approved', 'denied'] as const;
export type StoredRequestStatus = (typeof STORED_REQUEST_STATUSES)[number];

export type RequestState = 'open' | 'approved' | 'denied' | 'expired' | 'closed';

export interface RequestFacts {
    readonly status: StoredRequestStatus;
    readonly requestedAt: Date;
    readonly taskOpen: boolean;
}

export const requestState = ({ status, requestedAt, taskOpen }: RequestFacts, now: Date): RequestState => {
    if (status !== 'pending') return status;
    if (now.getTime() - requestedAt.getTime() > APPROVAL_LIFETIME_MS) return 'expired';
    return taskOpen ? 'open' : 'closed';
};
