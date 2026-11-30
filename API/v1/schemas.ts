import { VISIBILITIES } from '../../Utils/domain/access.ts';
import { HISTORY_TYPES } from '../../Utils/domain/history.ts';
import { TASK_STATUS } from '../../Utils/domain/model.ts';
import { z } from 'zod';
import { snowflake } from '../../Config/variables.ts';
import { MAX_SEARCH_LENGTH } from '../../Utils/domain/search.ts';

export const MAX_PAGE = 200;
export const DEFAULT_PAGE = 50;
export const MAX_HOURS = 24 * 365;

const hours = z.coerce.number().positive().max(MAX_HOURS);

export const pageQuery = (fallback: number) =>
    z.object({
        limit: z.coerce.number().int().min(1).max(MAX_PAGE).default(fallback),
        cursor: z.string().min(1).max(2000).optional(),
    });

export const memberParams = z.object({ discordId: snowflake });

export const taskParams = z.object({ taskId: z.string().regex(/^[0-9a-f]{24}$/, { error: 'must be a task id' }) });

export const memberListQuery = pageQuery(DEFAULT_PAGE).extend({
    search: z.string().trim().max(MAX_SEARCH_LENGTH).default(''),
});

export const visibilityBody = z.object({ visibility: z.enum(VISIBILITIES) });

export const memberTasksQuery = pageQuery(DEFAULT_PAGE).extend({
    status: z.enum(Object.values(TASK_STATUS)).optional(),
});

export const historyQuery = pageQuery(DEFAULT_PAGE).extend({
    type: z.enum(HISTORY_TYPES).default('all'),
});

export const newMemberBody = z.object({
    discordId: snowflake,
    username: z.string().trim().min(1).max(100),
});

export const newTaskBody = z.object({
    discordId: snowflake,
    roleCategoryId: snowflake,
    roleName: z.string().trim().min(1).max(100).optional(),
    taskType: z.string().trim().min(1).max(50),
    taskName: z.string().trim().max(100).default(''),
    description: z.string().trim().max(1000).default(''),
    deadlineHours: hours.optional(),
});

export const extensionBody = z.object({ extensionHours: hours });

export const ANALYTICS_TASKS_DEFAULT = 100;
export const ANALYTICS_MEMBERS_DEFAULT = 200;

export const analyticsQuery = (fallback: number) =>
    z.looseObject({
        limit: z.coerce.number().int().min(1).max(MAX_PAGE).default(fallback),
        cursor: z.string().min(1).max(2000).optional(),
        sort: z.string().max(200).optional(),
    });
