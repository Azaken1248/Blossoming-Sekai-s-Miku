import type { TaskRepository } from '../Utils/DBUtils/types.ts';
import { type Note, taskTarget } from '../Utils/domain/audit.ts';
import type { Task } from '../Utils/domain/model.ts';

export const excuseTasks = async (
    tasks: Pick<TaskRepository, 'excuseOpen'>,
    discordId: string,
    note: Note,
): Promise<Task[]> => {
    const excused = await tasks.excuseOpen(discordId);
    for (const task of excused) note({ action: 'task.excused', target: taskTarget(task), reason: 'Member deboarded' });
    return excused;
};
