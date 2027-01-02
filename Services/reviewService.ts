import type { TaskRequest, TaskRequestRepository } from '../Utils/DBUtils/taskRequests.ts';
import type { AuditTrail } from '../Utils/domain/audit.ts';
import type { Task } from '../Utils/domain/model.ts';
import type { KeepGoing } from './leaseService.ts';
import { type ReviewStores, settleUnanswered } from './unansweredRequests.ts';

interface Dependencies {
    readonly tasks: ReviewStores['tasks'];
    readonly requests: ReviewStores['requests'] & Pick<TaskRequestRepository, 'listUnanswered'>;
    readonly audit: AuditTrail;
}

export interface Unanswered {
    readonly request: TaskRequest;
    readonly task: Task;
}

export const createReviewService = ({ tasks, requests, audit }: Dependencies) => ({
    closeUnanswered: async (
        announce: (closed: Unanswered) => Promise<void>,
        keepGoing: KeepGoing,
    ): Promise<boolean> => {
        for (const request of await requests.listUnanswered()) {
            const task = await audit.within((note) => settleUnanswered({ tasks, requests }, request, note));
            if (task) await announce({ request, task });
            if (!(await keepGoing())) return false;
        }
        return true;
    },
});

export type ReviewService = ReturnType<typeof createReviewService>;
