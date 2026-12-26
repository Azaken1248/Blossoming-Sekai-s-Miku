import express from 'express';
import {
    activityService,
    analyticsService,
    recordService,
    strikeService,
    visibilityService,
} from '../../Services/index.ts';
import { rosterRow, rosterView, type Viewer, withReasonsFor } from '../../Utils/domain/access.ts';
import type { QueryInput } from '../../Utils/domain/analyticsQuery.ts';
import { HOUR } from '../../Utils/domain/durations.ts';
import { getCardImage, getRedirectPage } from '../controllers/cardController.ts';
import { reads, sessionWrite } from '../access/index.ts';
import { refuse, REFUSALS } from '../access/refusals.ts';
import { readMode } from '../access/settings.ts';
import { viewerOf } from '../access/viewer.ts';
import { readJson } from '../body.ts';
import { profileService } from '../services.ts';
import { cachedOnce } from '../sharedCache.ts';
import { rateStore } from '../stores.ts';
import { keyedWrite, requireJson } from './auth.ts';
import { endpoint, sendData, sendPage, unknownRoute, problemHandler } from './http.ts';
import { REPLAYED_HEADER, sourceOf } from './idempotency.ts';
import { docsSite, sendSpec } from './docs/site.ts';
import { isTooSlow, notFound, problem, ProblemError, problemFor, TOO_SLOW } from './problem.ts';
import {
    analyticsQuery,
    ANALYTICS_MEMBERS_DEFAULT,
    ANALYTICS_TASKS_DEFAULT,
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
    DEFAULT_PAGE,
} from './schemas.ts';

const ANALYTICS_COMPAT = { success: true };

const members = express.Router();

members.get(
    '/',
    endpoint({ query: memberListQuery }, async ({ query }, res, req) => {
        const viewer = viewerOf(res);
        const view = rosterView(readMode(), viewer);
        if (view === 'login' || view === 'forbidden') {
            refuse(req, res, view === 'login' ? REFUSALS.login : REFUSALS.readScope);
            return;
        }
        const { data, next } = await profileService.rosterPage(query);
        sendPage(res, { data: data.map((row) => rosterRow(row, view, viewer)), next }, query.limit);
    }),
);

members.post(
    '/',
    keyedWrite,
    endpoint({ body: newMemberBody }, async ({ body }, res) => {
        sendData(res, await recordService.register(body.discordId, body.username), 201);
    }),
);

members.get(
    '/:discordId',
    reads.profile('discordId'),
    endpoint({ params: memberParams }, async ({ params }, res) => {
        const member = await profileService.record(params.discordId);
        if (!member) throw notFound('Member');
        sendData(res, member);
    }),
);

members.get(
    '/:discordId/summary',
    reads.profile('discordId'),
    endpoint({ params: memberParams }, async ({ params }, res) => {
        const summary = await profileService.summary(params.discordId);
        if (!summary) throw notFound('Member');
        sendData(res, summary);
    }),
);

const existing = async (discordId: string): Promise<void> => {
    if (!(await profileService.storedMember(discordId))) throw notFound('Member');
};

members.get(
    '/:discordId/stats',
    reads.profile('discordId'),
    endpoint({ params: memberParams }, async ({ params }, res) => {
        await existing(params.discordId);
        sendData(res, await activityService.stats(params.discordId));
    }),
);

members.get(
    '/:discordId/tasks',
    reads.profile('discordId'),
    endpoint({ params: memberParams, query: memberTasksQuery }, async ({ params, query }, res) => {
        await existing(params.discordId);
        const { status, ...page } = query;
        sendPage(res, await activityService.tasksPage(params.discordId, status, page), query.limit);
    }),
);

members.get(
    '/:discordId/requests',
    reads.profile('discordId'),
    endpoint({ params: memberParams }, async ({ params }, res) => {
        await existing(params.discordId);
        const requests = await activityService.requests(params.discordId);
        sendData(res, withReasonsFor(requests, viewerOf(res), params.discordId));
    }),
);

members.get(
    '/:discordId/history',
    reads.profile('discordId'),
    endpoint({ params: memberParams, query: historyQuery }, async ({ params, query }, res) => {
        await existing(params.discordId);
        const { type, ...page } = query;
        const { data, next } = await activityService.historyPage(params.discordId, type, page);
        sendPage(res, { data: withReasonsFor(data, viewerOf(res), params.discordId), next }, query.limit);
    }),
);

members.get('/:discordId/card.png', getCardImage);
members.get('/:discordId/share', getRedirectPage);

const strike = (apply: (discordId: string) => Promise<number | null>) =>
    endpoint({ params: memberParams }, async ({ params }, res) => {
        const strikes = await apply(params.discordId);
        if (strikes === null) throw notFound('Member');
        sendData(res, { strikes });
    });

members.post(
    '/:discordId/strikes/add',
    keyedWrite,
    strike((id) => strikeService.addExisting(id)),
);
members.post(
    '/:discordId/strikes/remove',
    keyedWrite,
    strike((id) => strikeService.removeExisting(id)),
);

const tasks = express.Router();

tasks.post(
    '/',
    keyedWrite,
    endpoint({ body: newTaskBody }, async ({ body }, res, req) => {
        const { deadlineHours, ...task } = body;
        const { value, replayed } = await recordService.assignOnce(
            { ...task, roleName: task.roleName, duration: deadlineHours === undefined ? null : deadlineHours * HOUR },
            sourceOf(req, res, body),
        );
        if (replayed) res.set(REPLAYED_HEADER, 'true');
        sendData(res, value, replayed ? 200 : 201);
    }),
);

tasks.post(
    '/:taskId/complete',
    keyedWrite,
    endpoint({ params: taskParams }, async ({ params }, res) => {
        const task = await recordService.complete(params.taskId);
        if (!task) {
            throw new ProblemError(problem(409, 'TASK_NOT_OPEN', 'Task not found, or already completed'));
        }
        sendData(res, task);
    }),
);

tasks.post(
    '/:taskId/extend',
    keyedWrite,
    endpoint({ params: taskParams, body: extensionBody }, async ({ params, body }, res) => {
        sendData(res, await recordService.extend(params.taskId, body.extensionHours * HOUR));
    }),
);

tasks.get(
    '/overdue',
    reads.everything,
    endpoint({ query: pageQuery(DEFAULT_PAGE) }, async ({ query }, res) => {
        sendPage(res, await recordService.overduePage(query), query.limit);
    }),
);

tasks.get(
    '/pending/:discordId',
    reads.profile('discordId'),
    endpoint({ params: memberParams }, async ({ params }, res) => {
        const task = await recordService.pending(params.discordId);
        if (!task) throw notFound('Pending task');
        sendData(res, task);
    }),
);

export const STATS_SECONDS = 300;
export const STATS_FAILURE_SECONDS = 60;

const analytics = express.Router();

analytics.use(reads.everything);

analytics.get(
    '/assignments',
    endpoint({ query: analyticsQuery(ANALYTICS_TASKS_DEFAULT) }, async ({ query }, res) => {
        const { limit, cursor, ...filters } = query;
        sendPage(res, await analyticsService.assignmentsPage(filters, { limit, cursor }), limit, ANALYTICS_COMPAT);
    }),
);

analytics.get(
    '/users',
    endpoint({ query: analyticsQuery(ANALYTICS_MEMBERS_DEFAULT) }, async ({ query }, res) => {
        sendPage(res, await analyticsService.membersPage(query), query.limit, ANALYTICS_COMPAT);
    }),
);

const statsOf = cachedOnce({
    name: 'stats',
    cache: rateStore.cache,
    compute: (query: QueryInput) => analyticsService.stats(query),
    seconds: STATS_SECONDS,
    failure: { matches: isTooSlow, seconds: STATS_FAILURE_SECONDS, remembered: () => new ProblemError(TOO_SLOW) },
});

analytics.get('/stats', async (req, res) => {
    const { groupBy, data } = await statsOf(req.query).catch((error: unknown) => {
        if (problemFor(error) === TOO_SLOW) res.setHeader('Retry-After', String(STATS_FAILURE_SECONDS));
        throw error;
    });
    res.json({ ...ANALYTICS_COMPAT, groupBy, data });
});

const me = express.Router();

me.put(
    '/visibility',
    sessionWrite,
    requireJson,
    readJson,
    endpoint({ body: visibilityBody }, async ({ body }, res) => {
        const { id } = viewerOf(res) as Extract<Viewer, { kind: 'session' }>;
        const visibility = await visibilityService.set(id, body.visibility);
        sendData(res, { visibility });
    }),
);

export const v1 = express.Router();

v1.use('/users', members);
v1.use('/assignments', tasks);
v1.use('/analytics', analytics);
v1.use('/me', me);
v1.get('/openapi.json', sendSpec);
v1.use('/docs', docsSite());
v1.use(unknownRoute);
v1.use(problemHandler);
