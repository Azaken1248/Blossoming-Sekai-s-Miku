import type { StoredTask } from '../../DB/Schemas/assignment.ts';
import { openTasksOf, type RepositoryDependencies, type TaskAndStoredMember } from './dependencies.ts';
import { toTask, toTaskWithMember } from './mappers.ts';
import { containsText } from './searchPattern.ts';
import type { HistoryFilters, TaskRepository } from './types.ts';

type TaskQueries = Pick<TaskRepository, 'findById' | 'findByIdentifier' | 'listOpen' | 'countHistory' | 'pageHistory'>;

export const HISTORY_TIME_MS = 10_000;

const historyQuery = (filters: HistoryFilters): Record<string, unknown> => {
    const query: Record<string, unknown> = {};
    if (filters.discordUserId) query['discordUserId'] = filters.discordUserId;
    if (filters.taskName) {
        const pattern = containsText(filters.taskName);
        query['$or'] = [{ taskName: pattern }, { taskType: pattern }];
    }
    if (filters.status) query['status'] = filters.status.toUpperCase();
    if (filters.roleName) query['roleName'] = containsText(filters.roleName);
    return query;
};

export const createTaskQueries = ({ tasks }: RepositoryDependencies): TaskQueries => ({
    findById: async (id) => {
        const stored = await tasks.findById(id).populate('userId').lean<TaskAndStoredMember>();
        return stored ? toTaskWithMember(stored) : null;
    },

    findByIdentifier: async (discordUserId, identifier) => {
        const stored = await tasks
            .findOne({ discordUserId, $or: [{ taskName: identifier }, { taskType: identifier }] })
            .lean<StoredTask>();
        return stored ? toTask(stored) : null;
    },

    listOpen: async (discordUserId) => (await openTasksOf(tasks, discordUserId)).map(toTask),

    countHistory: (filters) => {
        const query = historyQuery(filters);
        const counted = tasks.countDocuments(query).maxTimeMS(HISTORY_TIME_MS);
        return Object.keys(query).length === 0 ? counted.hint({ _id: 1 }) : counted;
    },

    pageHistory: async (filters, skip, limit) => {
        const stored = await tasks
            .find(historyQuery(filters))
            .sort({ assignedAt: -1, _id: 1 })
            .skip(skip)
            .limit(limit)
            .populate('userId')
            .maxTimeMS(HISTORY_TIME_MS)
            .lean<TaskAndStoredMember[]>();
        return stored.map(toTaskWithMember);
    },
});
