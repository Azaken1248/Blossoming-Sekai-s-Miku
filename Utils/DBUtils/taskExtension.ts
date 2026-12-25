import type { StoredTask } from '../../DB/Schemas/assignment.ts';
import { DomainError } from '../domain/errors.ts';
import { MAX_EXTENSIONS_PER_TASK, countExtensionsUsed } from '../domain/extensions.ts';
import { OPEN_STATUSES, type RepositoryDependencies } from './dependencies.ts';
import { toTask } from './mappers.ts';
import type { SeenTask, TaskRepository } from './types.ts';

const timeOf = (date: Date | null | undefined): number | null => date?.getTime() ?? null;

const changedSince = (seen: SeenTask, current: StoredTask): boolean =>
    timeOf(current.deadline) !== timeOf(seen.deadline) || countExtensionsUsed(current) !== countExtensionsUsed(seen);

const isClosed = ({ status }: StoredTask): boolean => !OPEN_STATUSES.some((open) => open === status);

export const createTaskExtension = ({ tasks }: RepositoryDependencies): Pick<TaskRepository, 'extend'> => ({
    extend: async (id, extensionMs, seen) => {
        if (!Number.isFinite(extensionMs) || extensionMs <= 0) throw new Error('INVALID_EXTENSION');
        const current = await tasks.findById(id).lean<StoredTask>();
        if (!current) throw new DomainError('TASK_NOT_FOUND');
        if (seen && (isClosed(current) || changedSince(seen, current))) throw new DomainError('TASK_CHANGED');
        if (!current.deadline) throw new DomainError('TASK_PAUSED');
        const used = countExtensionsUsed(current);
        if (used >= MAX_EXTENSIONS_PER_TASK) throw new DomainError('ALREADY_EXTENDED');
        const deadline = new Date(current.deadline.getTime() + extensionMs);
        const updated = await tasks
            .findOneAndUpdate(
                {
                    _id: id,
                    ...(seen ? { status: { $in: OPEN_STATUSES } } : {}),
                    deadline: current.deadline,
                    extensionCount: current.extensionCount ?? null,
                },
                { deadline, extensionCount: used + 1 },
                { returnDocument: 'after' },
            )
            .lean<StoredTask>();
        if (updated) return { ...toTask(updated), deadline };
        throw new DomainError((await tasks.exists({ _id: id })) ? 'TASK_CHANGED' : 'TASK_NOT_FOUND');
    },
});
