import { withExtended } from '../Utils/domain/extensions.ts';
import type { AnalyticsRecords } from '../Utils/DBUtils/analyticsRecords.ts';
import { buildFilter, buildSort, groupByOf, type QueryInput } from '../Utils/domain/analyticsQuery.ts';
import { pageFrom, type PageRequest } from '../Utils/domain/cursor.ts';

export const MEMBERS_SORT = '-joinedAt';

export interface PageInput {
    readonly limit: number;
    readonly cursor?: string | undefined;
}

export const createAnalyticsService = ({ records }: { readonly records: AnalyticsRecords }) => ({
    assignmentsPage: async (query: QueryInput, { limit, cursor }: PageInput) => {
        const page: PageRequest = { sort: buildSort(query['sort']), limit, cursor };
        return pageFrom((await records.pageAssignments(buildFilter(query), page)).map(withExtended), page);
    },

    membersPage: async ({ limit, cursor }: PageInput) => {
        const page: PageRequest = { sort: MEMBERS_SORT, limit, cursor };
        return pageFrom(await records.pageRoster(page), page);
    },

    stats: async (query: QueryInput) => {
        const groupBy = groupByOf(query);
        const data = await records.groupAssignments(buildFilter(query), groupBy);
        return { groupBy, data };
    },
});
