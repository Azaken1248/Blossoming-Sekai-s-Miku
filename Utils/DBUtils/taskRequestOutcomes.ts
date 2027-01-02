import type { StoredTaskRequest } from '../../DB/Schemas/taskRequest.ts';
import type { HiatusDecision } from '../domain/model.ts';
import { TASK_REQUEST_KINDS } from '../domain/requests.ts';
import { type TaskRequest, type TaskRequestDependencies, toRequest } from './taskRequestRecords.ts';

const DECIDED_AS = { approve: 'approved', deny: 'denied' } as const;

export const createTaskRequestOutcomes = ({ requests, clock }: Omit<TaskRequestDependencies, 'limits'>) => ({
    rememberCard: async (id: string, messageId: string): Promise<void> => {
        await requests.updateOne({ _id: id }, { $set: { messageId } });
    },

    close: async (id: string): Promise<void> => {
        await requests.updateOne({ _id: id, status: 'pending' }, { $set: { status: 'closed' } });
    },

    expire: async (id: string): Promise<boolean> => {
        const { modifiedCount } = await requests.updateOne(
            { _id: id, status: 'pending' },
            { $set: { status: 'expired' } },
        );
        return modifiedCount === 1;
    },

    closeForTasks: async (taskIds: readonly string[]): Promise<TaskRequest[]> => {
        const waiting = { kind: { $in: TASK_REQUEST_KINDS }, taskId: { $in: taskIds }, status: 'pending' } as const;
        const stored = await requests.find(waiting).sort({ _id: 1 }).lean<StoredTaskRequest[]>();
        await requests.updateMany(waiting, { $set: { status: 'closed' } });
        return stored.map(toRequest);
    },

    decide: async (id: string, decision: HiatusDecision, decidedBy: string): Promise<TaskRequest | null> => {
        const stored = await requests
            .findOneAndUpdate(
                { _id: id, status: 'pending' },
                { $set: { status: DECIDED_AS[decision], decidedBy, decidedAt: clock.now() } },
                { returnDocument: 'after' },
            )
            .lean<StoredTaskRequest>();
        return stored ? toRequest(stored) : null;
    },
});
