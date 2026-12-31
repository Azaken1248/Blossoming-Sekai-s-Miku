import { LIMITS } from '../../../Config/roleTable.ts';
import { msToDays } from '../../../Utils/domain/extensions.ts';
import type { z } from 'zod';
import {
    analyticsQuery,
    ANALYTICS_MEMBERS_DEFAULT,
    ANALYTICS_TASKS_DEFAULT,
    DEFAULT_PAGE,
    extensionBody,
    historyQuery,
    memberListQuery,
    memberParams,
    memberTasksQuery,
    newMemberBody,
    newTaskBody,
    pageQuery,
    taskParams,
    visibilityBody,
} from '../schemas.ts';

export type Access = 'public' | 'roster' | 'profile' | 'staff' | 'key' | 'session';
export type Answer = 'data' | 'page' | 'stats' | 'image' | 'html' | 'site' | 'spec';

export interface RouteDoc {
    readonly method: 'get' | 'post' | 'put';
    readonly path: string;
    readonly group: 'Members' | 'Tasks' | 'Analytics' | 'Me' | 'Docs';
    readonly summary: string;
    readonly description: string;
    readonly access: Access;
    readonly answer: Answer;
    readonly status?: number;
    readonly params?: z.ZodType;
    readonly query?: z.ZodType;
    readonly body?: z.ZodType;
    readonly idempotent?: boolean;
    readonly problems?: readonly string[];
}

const MEMBER = { params: memberParams, problems: ['NOT_FOUND'] } as const;
const WRITE_TASK = ['NOT_FOUND', 'BAD_ID', 'TASK_NOT_FOUND', 'TASK_CHANGED'] as const;
const ANALYTICS = ['BAD_QUERY', 'BAD_CURSOR', 'QUERY_TOO_SLOW'] as const;

export const ROUTES: readonly RouteDoc[] = [
    {
        method: 'get',
        path: '/users',
        group: 'Members',
        summary: 'List members',
        description:
            'Members, newest first, with names, avatars and roles. `search` finds any part of a name or the id, ignoring case.',
        access: 'roster',
        answer: 'page',
        query: memberListQuery,
        problems: ['BAD_QUERY', 'BAD_CURSOR', 'QUERY_TOO_SLOW'],
    },
    {
        method: 'post',
        path: '/users',
        group: 'Members',
        summary: 'Add a member',
        description: 'Creates the member, or answers with the stored one if the id already exists.',
        access: 'key',
        answer: 'data',
        status: 201,
        body: newMemberBody,
    },
    {
        method: 'get',
        path: '/users/{discordId}',
        group: 'Members',
        summary: 'Get a member',
        description: 'The stored member with their tasks.',
        access: 'profile',
        answer: 'data',
        ...MEMBER,
    },
    {
        method: 'get',
        path: '/users/{discordId}/summary',
        group: 'Members',
        summary: 'Get a member summary',
        description: 'The profile summary the website shows.',
        access: 'profile',
        answer: 'data',
        ...MEMBER,
    },
    {
        method: 'get',
        path: '/users/{discordId}/stats',
        group: 'Members',
        summary: 'Get a member’s task statistics',
        description:
            'Totals (open, overdue, completed on time and late, excused), on-time rate, extensions used, and completions per month for the last 12 months and per role.',
        access: 'profile',
        answer: 'data',
        ...MEMBER,
    },
    {
        method: 'get',
        path: '/users/{discordId}/tasks',
        group: 'Members',
        summary: 'List a member’s tasks',
        description: 'Newest first, optionally of one status.',
        access: 'profile',
        answer: 'page',
        params: memberParams,
        query: memberTasksQuery,
        problems: ['NOT_FOUND', 'BAD_CURSOR'],
    },
    {
        method: 'get',
        path: '/users/{discordId}/requests',
        group: 'Members',
        summary: 'List a member’s requests',
        description: `The latest 50 submission, extension and hiatus requests, newest first, each \`open\`, \`closed\` (its task finished), \`expired\` (past the ${String(msToDays(LIMITS.requestLifetimeMs))} days its buttons work), \`approved\` or \`denied\`. \`reason\` is \`null\` for anyone but the member, staff and a key with the \`read\` scope.`,
        access: 'profile',
        answer: 'data',
        ...MEMBER,
    },
    {
        method: 'get',
        path: '/users/{discordId}/history',
        group: 'Members',
        summary: 'List a member’s history',
        description:
            'Audit rows about the member, latest first; `type` is `all`, `strikes`, `hiatus`, `tasks` or `membership`. Who made each change is not shown. `reason` is `null` for anyone but the member, staff and a key with the `read` scope.',
        access: 'profile',
        answer: 'page',
        params: memberParams,
        query: historyQuery,
        problems: ['NOT_FOUND', 'BAD_CURSOR'],
    },
    {
        method: 'get',
        path: '/users/{discordId}/card.png',
        group: 'Members',
        summary: 'Get a member’s ID card',
        description:
            'A PNG. A missing member gets 404, a failed drawing 500 and too many drawings at once 503, each with a placeholder picture. Sends an `ETag` and answers 304 when unchanged.',
        access: 'profile',
        answer: 'image',
        params: memberParams,
    },
    {
        method: 'get',
        path: '/users/{discordId}/share',
        group: 'Members',
        summary: 'Open a member’s share page',
        description: 'An HTML page that sends the visitor to the member’s profile on the website.',
        access: 'profile',
        answer: 'html',
        params: memberParams,
    },
    {
        method: 'post',
        path: '/users/{discordId}/strikes/add',
        group: 'Members',
        summary: 'Add a strike',
        description: 'Answers with the member’s new strike count.',
        access: 'key',
        answer: 'data',
        ...MEMBER,
    },
    {
        method: 'post',
        path: '/users/{discordId}/strikes/remove',
        group: 'Members',
        summary: 'Remove a strike',
        description: 'Answers with the member’s new strike count.',
        access: 'key',
        answer: 'data',
        ...MEMBER,
    },
    {
        method: 'post',
        path: '/assignments',
        group: 'Tasks',
        summary: 'Assign a task',
        description:
            '`taskType` is one the role lists, or `custom` with `deadlineHours`. Without `deadlineHours` the role table sets the length. A member on hiatus gets the task paused. Repeating a request with the same `Idempotency-Key` returns the first answer with `Idempotency-Replayed: true`.',
        access: 'key',
        answer: 'data',
        status: 201,
        body: newTaskBody,
        idempotent: true,
        problems: [
            'MEMBER_NOT_FOUND',
            'MEMBER_DEBOARDED',
            'ROLE_UNKNOWN',
            'ROLE_NAME_MISMATCH',
            'TASK_TYPE_INVALID',
            'CUSTOM_DURATION_REQUIRED',
            'IDEMPOTENCY_KEY_REUSED',
        ],
    },
    {
        method: 'post',
        path: '/assignments/{taskId}/complete',
        group: 'Tasks',
        summary: 'Complete a task',
        description: 'Marks a pending or late task completed.',
        access: 'key',
        answer: 'data',
        params: taskParams,
        problems: ['TASK_NOT_OPEN'],
    },
    {
        method: 'post',
        path: '/assignments/{taskId}/extend',
        group: 'Tasks',
        summary: 'Extend a task',
        description: 'Moves the deadline by `extensionHours`. A task paused for a hiatus cannot be extended.',
        access: 'key',
        answer: 'data',
        params: taskParams,
        body: extensionBody,
        problems: [...WRITE_TASK, 'ALREADY_EXTENDED', 'TASK_PAUSED'],
    },
    {
        method: 'get',
        path: '/assignments/overdue',
        group: 'Tasks',
        summary: 'List overdue tasks',
        description: 'Pending tasks past their deadline, earliest deadline first.',
        access: 'staff',
        answer: 'page',
        query: pageQuery(DEFAULT_PAGE),
        problems: ['BAD_CURSOR'],
    },
    {
        method: 'get',
        path: '/assignments/pending/{discordId}',
        group: 'Tasks',
        summary: 'Get a member’s next pending task',
        description: 'The member’s next pending task.',
        access: 'profile',
        answer: 'data',
        ...MEMBER,
    },
    {
        method: 'get',
        path: '/analytics/assignments',
        group: 'Analytics',
        summary: 'List tasks for analytics',
        description:
            'Tasks with their member. Any other query field filters by that field; `sort` orders by allowed fields, `-` first for descending.',
        access: 'staff',
        answer: 'page',
        query: analyticsQuery(ANALYTICS_TASKS_DEFAULT),
        problems: ANALYTICS,
    },
    {
        method: 'get',
        path: '/analytics/users',
        group: 'Analytics',
        summary: 'List members for analytics',
        description: 'Members, newest first, without their tasks. Other query fields filter as on tasks.',
        access: 'staff',
        answer: 'page',
        query: analyticsQuery(ANALYTICS_MEMBERS_DEFAULT),
        problems: ANALYTICS,
    },
    {
        method: 'get',
        path: '/analytics/stats',
        group: 'Analytics',
        summary: 'Count tasks by a field',
        description:
            'Totals grouped by `groupBy` (`status` by default), after the same filters as the task list. Kept for 5 minutes per query. Analytics queries stop after 10 s with `503 QUERY_TOO_SLOW`; for stats that answer is kept for 60 s with `Retry-After: 60`.',
        access: 'staff',
        answer: 'stats',
        problems: ANALYTICS,
    },
    {
        method: 'put',
        path: '/me/visibility',
        group: 'Me',
        summary: 'Set your profile visibility',
        description: 'For the logged-in member. Needs the `x-csrf-token` header and a JSON body.',
        access: 'session',
        answer: 'data',
        body: visibilityBody,
        problems: ['UNSUPPORTED_MEDIA_TYPE'],
    },
    {
        method: 'get',
        path: '/openapi.json',
        group: 'Docs',
        summary: 'Get this API description',
        description: 'This OpenAPI document, built from the request schemas the API itself checks.',
        access: 'public',
        answer: 'spec',
    },
    {
        method: 'get',
        path: '/docs/',
        group: 'Docs',
        summary: 'Read the API reference',
        description: 'The API reference site, built from this document.',
        access: 'public',
        answer: 'site',
        problems: ['DOCS_NOT_BUILT'],
    },
];
