import type { TaskRequest, TaskRequestRepository } from '../Utils/DBUtils/taskRequests.ts';
import type { TaskRepository } from '../Utils/DBUtils/types.ts';
import { type Note, taskTarget } from '../Utils/domain/audit.ts';
import type { Task } from '../Utils/domain/model.ts';

export interface ExcusalStores {
    readonly tasks: Pick<TaskRepository, 'excuseOpen'>;
    readonly requests: Pick<TaskRequestRepository, 'closeForTasks'>;
}

export interface Excused {
    readonly excused: readonly Task[];
    readonly closed: readonly TaskRequest[];
}

export const excuseTasks = async (
    { tasks, requests }: ExcusalStores,
    discordId: string,
    note: Note,
): Promise<Excused> => {
    const excused = await tasks.excuseOpen(discordId);
    for (const task of excused) note({ action: 'task.excused', target: taskTarget(task), reason: 'Member deboarded' });
    return { excused, closed: await requests.closeForTasks(excused.map(({ id }) => id)) };
};
