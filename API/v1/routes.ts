import express from 'express';
import { analyticsService, recordService, strikeService } from '../../Services/index.ts';
import { HOUR } from '../../Utils/domain/durations.ts';
import { getCardImage, getRedirectPage } from '../controllers/cardController.ts';
import { profileService } from '../services.ts';
import { keyedWrite } from './auth.ts';
import { endpoint, sendData, sendPage, unknownRoute, problemHandler } from './http.ts';
import { notFound, problem, ProblemError } from './problem.ts';
import {
    analyticsQuery,
    ANALYTICS_MEMBERS_DEFAULT,
    ANALYTICS_TASKS_DEFAULT,
    extensionBody,
    memberListQuery,
    memberParams,
    newMemberBody,
    newTaskBody,
    pageQuery,
    taskParams,
    DEFAULT_PAGE,
} from './schemas.ts';

const ANALYTICS_COMPAT = { success: true };

const members = express.Router();

members.get(
    '/',
    endpoint({ query: memberListQuery }, async ({ query }, res) => {
        sendPage(res, await profileService.rosterPage(query), query.limit);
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
    endpoint({ params: memberParams }, async ({ params }, res) => {
        const member = await profileService.record(params.discordId);
        if (!member) throw notFound('Member');
        sendData(res, member);
    }),
);

members.get(
    '/:discordId/summary',
    endpoint({ params: memberParams }, async ({ params }, res) => {
        const summary = await profileService.summary(params.discordId);
        if (!summary) throw notFound('Member');
        sendData(res, summary);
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
    endpoint({ body: newTaskBody }, async ({ body }, res) => {
        const { deadlineHours, ...task } = body;
        const created = await recordService.assign({
            ...task,
            roleName: task.roleName,
            duration: deadlineHours === undefined ? null : deadlineHours * HOUR,
        });
        sendData(res, created, 201);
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
    endpoint({ query: pageQuery(DEFAULT_PAGE) }, async ({ query }, res) => {
        sendPage(res, await recordService.overduePage(query), query.limit);
    }),
);

tasks.get(
    '/pending/:discordId',
    endpoint({ params: memberParams }, async ({ params }, res) => {
        const task = await recordService.pending(params.discordId);
        if (!task) throw notFound('Pending task');
        sendData(res, task);
    }),
);

const analytics = express.Router();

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

analytics.get('/stats', async (req, res) => {
    const { groupBy, data } = await analyticsService.stats(req.query);
    res.json({ ...ANALYTICS_COMPAT, groupBy, data });
});

export const v1 = express.Router();

v1.use('/users', members);
v1.use('/assignments', tasks);
v1.use('/analytics', analytics);
v1.use(unknownRoute);
v1.use(problemHandler);
