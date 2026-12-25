import type { OpenedRequest, TaskRequest, TaskRequestRepository } from '../Utils/DBUtils/taskRequests.ts';
import type { Clock } from '../Utils/DBUtils/types.ts';
import { isBeingPosted } from '../Utils/domain/requests.ts';

export type { OpenedRequest, TaskRequest };

interface Dependencies {
    readonly requests: Pick<TaskRequestRepository, 'rememberCard' | 'withdraw' | 'close'>;
    readonly clock: Clock;
}

export const createRequestCardService = ({ requests, clock }: Dependencies) => ({
    isBeingPosted: ({ requestedAt }: TaskRequest): boolean => isBeingPosted(requestedAt, clock.now()),

    posted: ({ id }: TaskRequest, messageId: string): Promise<void> => requests.rememberCard(id, messageId),

    notPosted: async ({ request, created }: OpenedRequest): Promise<void> => {
        if (created) await requests.withdraw(request.id);
    },

    close: ({ id }: TaskRequest): Promise<void> => requests.close(id),
});

export type RequestCardService = ReturnType<typeof createRequestCardService>;
