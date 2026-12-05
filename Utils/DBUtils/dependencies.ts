import type { Model } from 'mongoose';
import type { StoredTask } from '../../DB/Schemas/assignment.ts';
import type { StoredMember } from '../../DB/Schemas/user.ts';
import type { Populated } from './mappers.ts';
import type { RunTransaction } from './transaction.ts';
import type { Clock } from './types.ts';
import { TASK_STATUS } from '../domain/model.ts';

export interface RepositoryDependencies {
    readonly tasks: Model<StoredTask>;
    readonly members: Model<StoredMember>;
    readonly transaction: RunTransaction;
    readonly clock: Clock;
}

export type TaskAndStoredMember = Populated<StoredTask, 'userId', StoredMember | null>;

export const OPEN_STATUSES = [TASK_STATUS.Pending, TASK_STATUS.Late];

export const WITHOUT_TASK_LIST = '-assignments';

export const openTasksOf = (tasks: Model<StoredTask>, discordUserId: string) =>
    tasks
        .find({ discordUserId, status: { $in: OPEN_STATUSES } })
        .sort({ _id: 1 })
        .lean<StoredTask[]>();
