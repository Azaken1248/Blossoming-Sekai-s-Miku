import type { StoredTask } from '../../DB/Schemas/assignment.ts';
import type { StoredMember } from '../../DB/Schemas/user.ts';
import { DomainError } from '../domain/errors.ts';
import { TASK_STATUS } from '../domain/model.ts';
import type { RepositoryDependencies } from './dependencies.ts';
import { toTask } from './mappers.ts';
import type { TaskRepository } from './types.ts';

type TaskWrites = Pick<TaskRepository, 'create' | 'findBySource' | 'setSubmissionChannel' | 'remove'>;

const DUPLICATE_KEY = 11000;

const schedule = (paused: boolean, now: Date, durationMs: number) =>
    paused ? { deadline: null, pausedAt: now } : { deadline: new Date(now.getTime() + durationMs), pausedAt: null };

const isSourceTaken = (error: unknown): boolean => {
    const { code, keyPattern } = error as { code?: unknown; keyPattern?: Record<string, unknown> };
    return code === DUPLICATE_KEY && keyPattern?.['sourceId'] !== undefined;
};

export const createTaskWrites = ({ tasks, members, transaction, clock }: RepositoryDependencies): TaskWrites => ({
    create: (task) =>
        transaction(async (session) => {
            const owner = await members
                .findById(task.memberId)
                .select('isOnHiatus')
                .session(session)
                .lean<Pick<StoredMember, 'isOnHiatus'>>();
            if (!owner) throw new DomainError('MEMBER_NOT_FOUND');
            const now = clock.now();
            const document = new tasks({
                userId: task.memberId,
                discordUserId: task.discordUserId,
                roleCategoryId: task.roleCategoryId,
                roleName: task.roleName,
                taskType: task.taskType,
                taskName: task.taskName ?? '',
                description: task.description ?? '',
                assignedAt: now,
                durationMs: task.durationMs,
                ...schedule(owner.isOnHiatus === true, now, task.durationMs),
                customExtension: task.customExtension ?? null,
                ...(task.sourceId === undefined ? {} : { sourceId: task.sourceId }),
                ...(task.sourceHash === undefined ? {} : { sourceHash: task.sourceHash }),
            });
            await document.save({ session }).catch((error: unknown) => {
                throw isSourceTaken(error) ? new DomainError('TASK_SOURCE_TAKEN') : error;
            });
            return toTask(document.toObject());
        }),

    findBySource: async (sourceId) => {
        const stored = await tasks.findOne({ sourceId }).select('+sourceHash').lean<StoredTask>();
        return stored ? { value: toTask(stored), hash: stored.sourceHash ?? null } : null;
    },

    setSubmissionChannel: async (id, channelId) => {
        await tasks.updateOne({ _id: id }, { submissionChannelId: channelId });
    },

    remove: (id) =>
        transaction(async (session) => {
            const removed = await tasks
                .findOneAndDelete({ _id: id, status: { $ne: TASK_STATUS.Completed } }, { session })
                .lean<StoredTask>();
            if (!removed) return (await tasks.exists({ _id: id }).session(session)) ? 'completed' : 'missing';
            return 'removed';
        }),
});
