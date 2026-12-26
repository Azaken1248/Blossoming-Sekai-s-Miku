import mongoose from 'mongoose';
import { REMINDER_THRESHOLDS } from '../../Config/roleTable.ts';
import Assignment from '../../DB/Schemas/assignment.ts';
import User from '../../DB/Schemas/user.ts';
import * as activity from '../../Utils/DBUtils/activityRecords.ts';
import * as analytics from '../../Utils/DBUtils/analyticsRecords.ts';
import * as api from '../../Utils/DBUtils/apiRecords.ts';
import { createMemberRepository } from '../../Utils/DBUtils/memberRepository.ts';
import { createTaskRepository } from '../../Utils/DBUtils/taskRepository.ts';
import { createTransactionRunner } from '../../Utils/DBUtils/transaction.ts';
import { discordIdOf, idOf, unit } from './fixtures.js';
import { summarise } from './plan.js';

const page = (sort) => ({ sort, limit: 20, cursor: undefined });

const count = async (pages) => {
    let found = 0;
    for await (const batch of pages) found += batch.length;
    return found;
};

export const repositoriesAt = (anchor) => {
    const dependencies = {
        tasks: Assignment,
        members: User,
        transaction: createTransactionRunner(mongoose.connection),
        clock: { now: () => anchor },
    };
    return { tasks: createTaskRepository(dependencies), members: createMemberRepository(dependencies) };
};

export const hotReads = ({ tasks, members }, anchor) => ({
    'member by id': ({ discordId }) => members.findByDiscordId(discordId),
    'member profile': ({ discordId }) => members.findProfile(discordId),
    'member availability': ({ discordId }) => members.findAvailability(discordId),
    'member active': ({ discordId }) => members.isActive(discordId),
    'members with strikes': async () => {
        await members.countWithStrikes();
        return members.pageWithStrikes(0, 20);
    },
    'task by id': ({ taskId }) => tasks.findById(taskId),
    'task by name': ({ discordId }) => tasks.findByIdentifier(discordId, 'skit'),
    'open tasks': ({ discordId }) => tasks.listOpen(discordId),
    'members by ids': ({ memberId }) => members.findByIds([memberId]),
    'member history': async ({ discordId }) => {
        await tasks.countHistory({ discordUserId: discordId });
        return tasks.pageHistory({ discordUserId: discordId }, 0, 5);
    },
    'task groups': ({ discordId }) => activity.taskGroups(discordId),
    'member tasks page': ({ discordId }) => activity.pageMemberTasks(discordId, undefined, page('-assignedAt')),
    'member pending page': ({ discordId }) => activity.pageMemberTasks(discordId, 'PENDING', page('-assignedAt')),
    'audit history page': ({ discordId }) => activity.pageHistory(discordId, ['task.assigned'], page('-at')),
    'member requests': ({ discordId }) => activity.memberRequests(discordId, 50),
    'api member': ({ discordId }) => api.memberRecord(discordId),
    'api stored member': ({ discordId }) => api.storedMember(discordId),
    'api summary': ({ discordId }) => api.summaryRecord(discordId),
    'api pending task': ({ discordId }) => api.fetchPendingTask(discordId),
    'overdue page': () => api.pageOverdueTasks(page('deadline'), anchor),
    'roster page': () => api.pageUsers({ search: '', page: page('-joinedAt') }),
    'assignments page': () => analytics.pageAssignments({}, page('-assignedAt')),
    'pending assignments page': () => analytics.pageAssignments({ status: 'PENDING' }, page('-assignedAt')),
    'role assignments page': () => analytics.pageAssignments({ roleName: 'VA' }, page('-assignedAt')),
    'analytics roster page': () => analytics.pageRoster(page('-joinedAt')),
});

export const fullPasses = ({ members }) => ({
    'analytics by role': () => analytics.groupAssignments({}, 'roleName'),
    'analytics by status': () => analytics.groupAssignments({}, 'status'),
    'member search by text': () => api.pageUsers({ search: 'member12', page: page('-joinedAt') }),
    'free members list': () => members.listFree(),
});

export const schedulerScans = ({ tasks }) => ({
    'due reminders': () => count(tasks.dueReminders(REMINDER_THRESHOLDS)),
    overdue: () => count(tasks.overdue()),
    'late notices': () => count(tasks.lateNotices()),
});

export const subjectFor = (step, run) => {
    const member = Math.floor(unit(run, 31) * step.members);
    return {
        discordId: discordIdOf(member),
        memberId: idOf('member', member).toString(),
        taskId: idOf('task', Math.floor(unit(run, 32) * step.tasks)).toString(),
    };
};

export const timeRead = async (read, subjects, guard = (work) => work()) => {
    const samples = [];
    try {
        for (const subject of subjects) {
            const started = performance.now();
            await guard(() => read(subject));
            samples.push(performance.now() - started);
        }
        return summarise(samples);
    } catch (error) {
        return { ...summarise(samples), error: error instanceof Error ? error.message : String(error) };
    }
};

export const examined = async (db, work) => {
    await db.command({ profile: 0 });
    await db.collection('system.profile').drop();
    await db.command({ profile: 2 });
    try {
        await work();
    } catch {
        return null;
    } finally {
        await db.command({ profile: 0 });
    }
    const operations = await db
        .collection('system.profile')
        .find({ planSummary: { $exists: true } })
        .toArray();
    return {
        docsExamined: Math.max(0, ...operations.map(({ docsExamined }) => docsExamined ?? 0)),
        keysExamined: Math.max(0, ...operations.map(({ keysExamined }) => keysExamined ?? 0)),
        collectionScan: operations.some(({ planSummary }) => planSummary.includes('COLLSCAN')),
    };
};
