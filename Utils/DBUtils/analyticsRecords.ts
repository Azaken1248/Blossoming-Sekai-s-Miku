import Assignment from '../../DB/Schemas/assignment.ts';
import User from '../../DB/Schemas/user.ts';
import type { Filter } from '../domain/analyticsQuery.ts';
import { cursorFilter, sortWithId, type PageRequest } from '../domain/cursor.ts';

export type StoredRecord = Readonly<Record<string, unknown>>;

export const ANALYTICS_TIME_MS = 10_000;

const OWNER_FIELDS = 'discordId username strikes isOnHiatus roles joinedAt';
const ROSTER_FIELDS = 'discordId username strikes isOnHiatus isDeboarded roles joinedAt';

export const pageAssignments = (filter: Filter, page: PageRequest) =>
    Assignment.find({ $and: [filter, cursorFilter(page)] })
        .populate('userId', OWNER_FIELDS)
        .sort(sortWithId(page.sort))
        .limit(page.limit + 1)
        .maxTimeMS(ANALYTICS_TIME_MS)
        .lean<StoredRecord[]>();

export const pageRoster = (page: PageRequest) =>
    User.find(cursorFilter(page))
        .sort(sortWithId(page.sort))
        .limit(page.limit + 1)
        .select(ROSTER_FIELDS)
        .lean<StoredRecord[]>();

const countWhere = (field: unknown) => ({ $sum: { $cond: [{ $eq: [field, true] }, 1, 0] } });

const EXTENDED = { $gt: [{ $ifNull: ['$extensionCount', 0] }, 0] };

export const groupAssignments = (match: Filter, field: string) =>
    Assignment.aggregate<StoredRecord>([
        { $match: match },
        {
            $group: {
                _id: field === 'hasExtended' ? EXTENDED : `$${field}`,
                totalTasks: { $sum: 1 },
                avgExtensions: { $avg: '$extensionCount' },
                extendedTasks: countWhere(EXTENDED),
                firstRemindersSent: countWhere('$firstReminderSent'),
            },
        },
        { $sort: { totalTasks: -1 } },
    ]).option({ maxTimeMS: ANALYTICS_TIME_MS });

export interface AnalyticsRecords {
    readonly pageAssignments: typeof pageAssignments;
    readonly pageRoster: typeof pageRoster;
    readonly groupAssignments: typeof groupAssignments;
}
