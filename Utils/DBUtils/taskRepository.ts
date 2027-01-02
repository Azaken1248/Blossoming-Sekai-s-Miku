import type { RepositoryDependencies } from './dependencies.ts';
import { createTaskExcusal } from './taskExcusal.ts';
import { createTaskExtension } from './taskExtension.ts';
import { createTaskQueries } from './taskQueries.ts';
import { createTaskResolution } from './taskResolution.ts';
import { createTaskReview } from './taskReview.ts';
import { createTaskSchedule } from './taskSchedule.ts';
import { createTaskReminders } from './taskReminders.ts';
import { createTaskWrites } from './taskWrites.ts';
import type { TaskRepository } from './types.ts';

export type { RepositoryDependencies } from './dependencies.ts';

export const createTaskRepository = (dependencies: RepositoryDependencies): TaskRepository => ({
    ...createTaskQueries(dependencies),
    ...createTaskWrites(dependencies),
    ...createTaskResolution(dependencies),
    ...createTaskSchedule(dependencies),
    ...createTaskReminders(dependencies),
    ...createTaskExtension(dependencies),
    ...createTaskReview(dependencies),
    ...createTaskExcusal(dependencies),
});
