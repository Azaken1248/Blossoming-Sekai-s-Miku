import type { Task } from './model.ts';
import type { TaskRequestKind } from './requests.ts';

interface Waiting {
    readonly taskId: string;
    readonly requestedAt: Date;
}

export const askedInTime = (requestedAt: Date, deadline: Date | null): boolean =>
    deadline !== null && requestedAt < deadline;

export const onHold = ({ id, deadline }: Pick<Task, 'id' | 'deadline'>, waiting: readonly Waiting[]): boolean =>
    waiting.some(({ taskId, requestedAt }) => taskId === id && askedInTime(requestedAt, deadline));

export const waitingSince = (waiting: readonly Waiting[]): ReadonlyMap<string, Date> => {
    const since = new Map<string, Date>();
    for (const { taskId, requestedAt } of waiting) {
        const earlier = since.get(taskId);
        if (!earlier || requestedAt < earlier) since.set(taskId, requestedAt);
    }
    return since;
};

interface Review {
    readonly deadline: Date;
    readonly topUpUsed: boolean;
    readonly requestedAt: Date;
    readonly answeredAt: Date;
    readonly leastMs: number;
}

export interface ReviewedDeadline {
    readonly deadline: Date;
    readonly reviewTopUpUsed: boolean;
}

export const deadlineAfterReview = (review: Review): ReviewedDeadline => {
    const { topUpUsed, leastMs } = review;
    const [deadline, requestedAt, answeredAt] = [review.deadline, review.requestedAt, review.answeredAt].map(
        Number,
    ) as [number, number, number];
    const kept = Math.max(deadline, answeredAt + Math.min(deadline - requestedAt, leastMs));
    const toppedUp = Math.max(kept, answeredAt + leastMs);
    if (topUpUsed || toppedUp === kept) return { deadline: new Date(kept), reviewTopUpUsed: topUpUsed };
    return { deadline: new Date(toppedUp), reviewTopUpUsed: true };
};

export const EXPIRED_ACTION = {
    submission: 'submission.expired',
    extension: 'extension.expired',
} as const satisfies Record<TaskRequestKind, string>;
